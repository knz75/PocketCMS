import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { saveDeclarativeBlock, setBlockStatus } from "@/core/registry";
import { saveRecord, submitForm } from "@/core/declarative/records";
import type { AuthUser } from "@/core/auth";
import { saveFile, staffCanSeeFile } from "@/core/files";
import { BodyTooLarge, readBody, readForm } from "@/core/http/body";
import { clientIp, inCidr } from "@/core/http/limit";
import { sql } from "@/core/db/pg";
import { setSetting } from "@/core/db/settings";
import { useTestDb } from "./db";

vi.mock("@/core/llm", () => ({ structured: async () => ({}), llmEnabled: async () => false }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set() {}, get() {}, delete() {} }), headers: async () => new Headers() }));
// Кто «вошёл» - задаёт тест.
const session: { user: AuthUser | null } = { user: null };
vi.mock("@/core/auth", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return { ...real, currentUser: async () => session.user, currentStaff: async () => session.user, currentAdmin: async () => (session.user?.role === "admin" ? session.user : null) };
});
const { createUser } = await import("@/core/auth");
const { GET: download } = await import("@/app/files/[id]/route");
const { POST: apply } = await import("@/app/api/blocks/[id]/apply/route");
const { POST: formUpload } = await import("@/app/api/forms/[id]/files/route");
const { POST: login } = await import("@/app/api/auth/login/route");

const block = (id: string, title: string, extra: Partial<BlockSpec> = {}): BlockSpec => ({
  format: 1, id, title, version: "1.0.0", item: { name: title, plural: title },
  fields: [
    { key: "name", label: "Имя", type: "text", required: true },
    { key: "doc", label: "Документ", type: "file" },
  ],
  title_field: "name",
  ...extra,
});
const hr = block("hr", "Кадры");
const sales = block("sales", "Продажи", { form: { path: "zakaz", title: "Заказ", fields: ["name", "doc"] } });
const pdf = Buffer.from("%PDF-1.4\n%test\n");
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("файлы: блок Б недоступен сотруднику блока А", () => {
  useTestDb();
  let owner: AuthUser, seller: AuthUser, viewer: AuthUser;
  let hrFile: string, salesFile: string, salesRec: string;
  beforeAll(async () => {
    await setSetting("install_done", true);
    for (const s of [hr, sales]) {
      await saveDeclarativeBlock(specToManifest(s), s);
      await setBlockStatus(s.id, "active");
    }
    owner = await createUser("owner@x.test", "password-123456");
    seller = await createUser("seller@x.test", "password-123456", "editor", ["sales"]);
    viewer = await createUser("viewer@x.test", "password-123456", "viewer", ["sales"]);
    hrFile = (await saveFile(pdf, "contract.pdf", "admin", owner.id)).id;
    salesFile = (await saveFile(pdf, "offer.pdf", "admin", seller.id)).id;
    await saveRecord(hr, { data: { name: "Иванов", doc: hrFile } });
    const r = await saveRecord(sales, { data: { name: "Заказ", doc: salesFile } });
    if (!r.ok) throw new Error("save");
    salesRec = r.id;
  });
  beforeEach(() => (session.user = null));

  it("скачивание: свой блок - да, чужой - 404, без входа - 404", async () => {
    session.user = seller;
    expect((await download(new Request("http://x"), ctx(salesFile))).status).toBe(200);
    expect((await download(new Request("http://x"), ctx(hrFile))).status).toBe(404);
    session.user = viewer;
    expect((await download(new Request("http://x"), ctx(salesFile))).status).toBe(200);
    expect((await download(new Request("http://x"), ctx(hrFile))).status).toBe(404);
    session.user = null;
    expect((await download(new Request("http://x"), ctx(hrFile))).status).toBe(404);
    session.user = owner;
    expect((await download(new Request("http://x"), ctx(hrFile))).status).toBe(200);
  });

  it("подставить id чужого файла в свою запись нельзя - иначе файл открылся бы через неё", async () => {
    session.user = seller;
    const body = (data: Record<string, unknown>) =>
      new Request("http://x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: salesRec, data }) });
    const bad = await apply(body({ name: "Заказ", doc: hrFile }), ctx("sales"));
    expect(bad.status).toBe(422);
    expect((await bad.json()).errors.map((e: { field: string }) => e.field)).toEqual(["doc"]);
    expect(await staffCanSeeFile(seller, hrFile)).toBe(false);
    // Свой файл, только что загруженный, - можно; неизменённое значение - можно.
    const mine = (await saveFile(pdf, "new.pdf", "admin", seller.id)).id;
    expect((await apply(body({ name: "Заказ", doc: mine }), ctx("sales"))).status).toBe(200);
    expect((await apply(body({ name: "Заказ 2", doc: mine }), ctx("sales"))).status).toBe(200);
    // Файл, загруженный другим сотрудником и ещё не в записи, - тоже нельзя.
    const other = (await saveFile(pdf, "x.pdf", "admin", owner.id)).id;
    expect((await apply(body({ name: "Заказ", doc: other }), ctx("sales"))).status).toBe(422);
  });

  it("форма сайта: посетитель не прикрепит чужой файл, только загруженный через форму", async () => {
    const r1 = await submitForm(sales, { name: "Хитрый", doc: hrFile });
    expect(r1.ok).toBe(false);
    const fromSite = (await saveFile(pdf, "scan.pdf", "site")).id;
    expect((await submitForm(sales, { name: "Честный", doc: fromSite })).ok).toBe(true);
    // Тот же файл второй раз (уже в заявке) - нет.
    expect((await submitForm(sales, { name: "Повтор", doc: fromSite })).ok).toBe(false);
  });

  it("огромный файл без Content-Length в форму сайта: 413, поток остановлен", async () => {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent >= 200 * 1024 * 1024) return c.close();
        sent += 64 * 1024;
        c.enqueue(new Uint8Array(64 * 1024));
      },
    });
    const req = new Request("http://x", { method: "POST", body, headers: { "content-type": "multipart/form-data; boundary=x", "x-forwarded-for": "198.51.100.7" }, duplex: "half" } as RequestInit);
    expect(req.headers.get("content-length")).toBeNull();
    const res = await formUpload(req, ctx("sales"));
    expect(res.status).toBe(413);
    // Читали чуть больше 10 МБ, а не все 200 МБ.
    expect(sent).toBeLessThan(12 * 1024 * 1024);
  });

  it("вход: 30 одновременных неверных попыток - ровно 10 проверок пароля, остальные 429", async () => {
    await sql()`delete from rate_hits`;
    const one = () =>
      login(new Request("http://x", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" }, body: JSON.stringify({ email: "owner@x.test", password: "wrong" }) }));
    const codes = (await Promise.all(Array.from({ length: 30 }, one))).map((r) => r.status);
    expect(codes.filter((c) => c === 401)).toHaveLength(10);
    expect(codes.filter((c) => c === 429)).toHaveLength(20);
    // После перезапуска (новый процесс читает ту же базу) блокировка на месте.
    expect((await one()).status).toBe(429);
    // Другой адрес: лимит на e-mail (30) отдельный, его не исчерпали.
    const other = await login(new Request("http://x", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.10" }, body: JSON.stringify({ email: "owner@x.test", password: "password-123456" }) }));
    expect(other.status).toBe(200);
  });
});

describe("адрес клиента: первый недоверенный справа", () => {
  const req = (xff: string) => new Request("http://x", { headers: { "x-forwarded-for": xff } });
  it("подделка слева не помогает", () => {
    expect(clientIp(req("1.1.1.1, 203.0.113.5"))).toBe("203.0.113.5");
    // Прокси хостинга во внутренней сети - пропускается.
    expect(clientIp(req("1.1.1.1, 203.0.113.5, 10.0.0.2"))).toBe("203.0.113.5");
    expect(clientIp(req("203.0.113.5, ::1"))).toBe("203.0.113.5");
  });
  it("внешний прокси (Cloudflare) - только из списка TRUSTED_PROXIES", () => {
    expect(clientIp(req("203.0.113.5, 173.245.48.5"))).toBe("173.245.48.5");
    process.env.TRUSTED_PROXIES = "173.245.48.0/20, 2400:cb00::/32";
    expect(clientIp(req("1.1.1.1, 203.0.113.5, 173.245.48.5"))).toBe("203.0.113.5");
    expect(clientIp(req("203.0.113.5, 2400:cb00::1"))).toBe("203.0.113.5");
    delete process.env.TRUSTED_PROXIES;
  });
  it("сети", () => {
    expect(inCidr("172.20.1.1", "172.16.0.0/12")).toBe(true);
    expect(inCidr("172.32.0.1", "172.16.0.0/12")).toBe(false);
    expect(inCidr("::ffff:10.1.2.3", "10.0.0.0/8")).toBe(true);
    expect(inCidr("fd12::5", "fc00::/7")).toBe(true);
    expect(inCidr("не адрес", "10.0.0.0/8")).toBe(false);
  });
});

describe("чтение тела запроса", () => {
  it("лживый Content-Length не помогает; форма в пределе читается", async () => {
    const big = new Request("http://x", { method: "POST", body: "x".repeat(2000), headers: { "content-length": "10" } });
    await expect(readBody(big, 1000)).rejects.toBeInstanceOf(BodyTooLarge);
    const fd = new FormData();
    fd.append("file", new File([pdf], "a.pdf"));
    expect(((await readForm(new Request("http://x", { method: "POST", body: fd }), 1024 * 1024))?.get("file") as File).name).toBe("a.pdf");
  });
  it("клиент оборвал передачу - ошибка, а не зависание", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(1000));
        c.error(new Error("connection reset"));
      },
    });
    await expect(readBody(new Request("http://x", { method: "POST", body, duplex: "half" } as RequestInit), 1024 * 1024)).rejects.toThrow("connection reset");
  });
});
