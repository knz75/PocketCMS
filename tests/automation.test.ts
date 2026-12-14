import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { saveDeclarativeBlock, setBlockStatus } from "@/core/registry";
import { getRecord, saveRecord } from "@/core/declarative/records";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

process.env.SECRETS_KEY = crypto.randomBytes(32).toString("base64");
process.env.WEB_FETCH_ALLOW_PRIVATE = "1"; // вебхук уходит на локальный тестовый сервер

// Настоящий ИИ не вызывается: в тесте ИИ играет заранее заданный ответ.
const structured = vi.fn();
vi.mock("@/core/llm", () => ({ structured: (...a: unknown[]) => structured(...a), llmEnabled: async () => true }));

const { collect, deliver, saveRule } = await import("@/core/notify/rules");
const channels = await import("@/core/notify/channels");
const { ingest, saveSource, sourceByToken, toRecordData, listSources } = await import("@/core/automation");
const { POST: webhookIn } = await import("@/app/api/in/[token]/route");

const leads: BlockSpec = {
  format: 1, id: "leads", title: "Заявки", version: "1.0.0", item: { name: "Заявка", plural: "Заявки" },
  fields: [
    { key: "name", label: "Имя", type: "text", required: true },
    { key: "email", label: "E-mail", type: "email" },
    { key: "kind", label: "Тип работ", type: "select", options: ["ремонт", "покраска", "другое"] },
    { key: "note", label: "Описание", type: "textarea" },
    { key: "doc", label: "Файл", type: "file" },
  ],
  title_field: "name",
  statuses: [{ key: "new", label: "Новая" }, { key: "work", label: "В работе" }],
};

const sent: { channel: string; target: string; subject: string; body: string }[] = [];
channels.senders.email = async (m) => void sent.push(m);
channels.senders.telegram = async (m) => void sent.push(m);

const run = async () => {
  for (let i = 0; i < 3; i++) {
    await collect();
    await deliver();
  }
};

describe("правила: действия", () => {
  useTestDb();
  let hook: http.Server;
  const got: unknown[] = [];
  beforeAll(async () => {
    await saveDeclarativeBlock(specToManifest(leads), leads);
    await setBlockStatus("leads", "active");
    await channels.saveEmail({ host: "smtp.example.com", port: 587, user: "me@example.com", password: "x", from: "me@example.com" });
    hook = http.createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        got.push(JSON.parse(b));
        res.end("ok");
      });
    });
    await new Promise<void>((r) => hook.listen(0, "127.0.0.1", r));
  });
  afterAll(() => hook.close());
  beforeEach(async () => {
    sent.length = 0;
    got.length = 0;
    structured.mockReset();
    await sql()`delete from notifications`;
    await sql()`delete from rules`;
    await collect();
  });

  it("проверка параметров действий", async () => {
    const r1 = await saveRule({ block_id: "leads", event: "created", action: "set_stage", params: { stage: "nope" } });
    expect(r1.ok ? [] : r1.errors.map((e) => e.field)).toEqual(["stage"]);
    const r2 = await saveRule({ block_id: "leads", event: "created", action: "email_client", params: { field: "name", subject: "" } });
    expect(r2.ok ? [] : r2.errors.map((e) => e.field).sort()).toEqual(["field", "subject", "template"]);
    const r3 = await saveRule({ block_id: "leads", event: "created", action: "set_field", params: { field: "kind", value: "нет такого" } });
    expect(r3.ok ? [] : r3.errors.map((e) => e.field)).toEqual(["value"]);
    const r4 = await saveRule({ block_id: "leads", event: "created", action: "ai", params: { instructions: "", fields: ["doc"] } });
    expect(r4.ok ? [] : r4.errors.map((e) => e.field)).toEqual(["instructions", "fields"]);
    const r5 = await saveRule({ block_id: "leads", event: "created", action: "webhook", params: { url: "ftp://x" } });
    expect(r5.ok ? [] : r5.errors.map((e) => e.field)).toEqual(["url"]);
  });

  it("новая заявка: письмо клиенту, статус, поле; без зацикливания", async () => {
    await saveRule({ block_id: "leads", event: "created", action: "email_client", params: { field: "email", subject: "Заявка {name} принята" }, template: "Здравствуйте, {name}! Мы получили заявку." });
    await saveRule({ block_id: "leads", event: "created", action: "set_stage", params: { stage: "work" } });
    await saveRule({ block_id: "leads", event: "updated", action: "set_field", params: { field: "kind", value: "другое" } });
    await saveRule({ block_id: "leads", event: "status_changed", channel: "telegram", target: "123" });
    const r = await saveRecord(leads, { data: { name: "Анна", email: "anna@example.com" } });
    if (!r.ok) throw new Error();
    await run();
    const rec = await getRecord(leads, r.id);
    expect(rec?.stage).toBe("work");
    // «запись изменили» не срабатывает на изменения самих правил
    expect(rec?.data.kind).toBeNull();
    const mail = sent.find((m) => m.channel === "email");
    expect(mail).toMatchObject({ target: "anna@example.com", subject: "Заявка Анна принята" });
    expect(mail?.body).toContain("Здравствуйте, Анна!");
    // смена статуса правилом - обычное событие: владелец о нём узнаёт
    expect(sent.some((m) => m.channel === "telegram")).toBe(true);
  });

  it("письмо клиенту без e-mail - пропуск с причиной", async () => {
    await saveRule({ block_id: "leads", event: "created", action: "email_client", params: { field: "email", subject: "Привет" }, template: "Текст" });
    await saveRecord(leads, { data: { name: "Без почты" } });
    await run();
    const [n] = await sql()`select status, error from notifications`;
    expect(n).toMatchObject({ status: "skipped", error: "В записи нет e-mail клиента" });
  });

  it("шаг ИИ: заполняет только отмеченные пустые поля и только допустимыми значениями", async () => {
    await saveRule({ block_id: "leads", event: "created", action: "ai", params: { instructions: "Определи тип работ", fields: ["kind", "note"] } });
    structured.mockResolvedValueOnce({ ok: true, data: { fields: { kind: "покраска", note: null } } });
    const r = await saveRecord(leads, { data: { name: "Иван", note: "Покрасить забор 20 м" } });
    if (!r.ok) throw new Error();
    await run();
    expect(structured).toHaveBeenCalledTimes(1);
    const call = structured.mock.calls[0][0];
    expect(call.messages[0].content).toContain("Покрасить забор");
    // описание уже заполнено - ИИ его не трогает и не получает в FILL
    expect(Object.keys(call.schema.properties.fields.properties)).toEqual(["kind"]);
    expect((await getRecord(leads, r.id))?.data).toMatchObject({ kind: "покраска", note: "Покрасить забор 20 м" });
  });

  it("исходящий вебхук отправляет запись", async () => {
    const url = `http://127.0.0.1:${(hook.address() as AddressInfo).port}/hook`;
    await saveRule({ block_id: "leads", event: "created", action: "webhook", params: { url } });
    await saveRecord(leads, { data: { name: "Пётр" } });
    await run();
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ event: "created", block: "leads", record: { data: { name: "Пётр" } } });
    const [n] = await sql()`select status from notifications`;
    expect(n.status).toBe("sent");
  });
});

describe("подключения: входящий вебхук и почта", () => {
  useTestDb();
  beforeAll(async () => {
    await saveDeclarativeBlock(specToManifest(leads), leads);
    await setBlockStatus("leads", "active");
  });
  beforeEach(async () => {
    sent.length = 0;
    await sql()`delete from notifications`;
    await sql()`delete from rules`;
    await collect();
  });

  it("значения источника -> поля записи", () => {
    const d = toRecordData(leads, { name: "subject", email: "from", note: "text" }, { values: { subject: "Нужен ремонт", from: "a@b.pl", text: "Текст письма", date: "2026-12-14" } }, false);
    expect(d).toMatchObject({ name: "Нужен ремонт", email: "a@b.pl", note: "Текст письма" });
    // без сопоставления: по ключу или названию поля, остальное - в описание
    const w = toRecordData(leads, {}, { values: { Имя: "Ола", "e-mail": "o@x.pl", city: "Kraków", phone: "123" } });
    expect(w).toMatchObject({ name: "Ола", email: "o@x.pl", note: "city: Kraków\nphone: 123" });
    // описание уже пришло - лишние ключи дописываются после него, а не теряются
    expect(toRecordData(leads, {}, { values: { name: "X", note: "Текст", utm: "fb" } }).note).toBe("Текст\n\nutm: fb");
  });

  it("вебхук: адрес показывается один раз, запись создаётся, правило «из почты или вебхука» срабатывает", async () => {
    const s = await saveSource({ kind: "webhook", block_id: "leads" });
    if (!s.ok || !s.token) throw new Error("no token");
    expect(JSON.stringify(await listSources())).not.toContain(s.token);
    await saveRule({ block_id: "leads", event: "created_inbox", channel: "telegram", target: "1" });
    const call = (token: string, body: unknown) =>
      webhookIn(new Request("http://x/api/in/" + token, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ token }) });
    expect((await call("x".repeat(32), { name: "A" })).status).toBe(404);
    const ok = await call(s.token, { name: "Мария", email: "плохой", kind: "ремонт", files: [{ name: "a.txt", data: Buffer.from("hi").toString("base64") }] });
    expect(ok.status).toBe(200);
    const [rec] = await sql()`select data from block_records where block_id = 'leads' and data->>'name' = 'Мария'`;
    expect(rec.data).toMatchObject({ kind: "ремонт", email: null });
    expect(rec.data.doc).toMatch(/^[0-9a-f-]{36}$/);
    // у блока нет страниц на сайте - файл из заявки без входа не скачать
    const { isPublicFile } = await import("@/core/files");
    expect(await isPublicFile(rec.data.doc)).toBe(false);
    await collect();
    await deliver();
    expect(sent).toHaveLength(1);
    // запись из админки это правило не запускает
    await saveRecord(leads, { data: { name: "Из админки" } });
    await collect();
    await deliver();
    expect(sent).toHaveLength(1);
    expect((await sourceByToken(s.token))?.received).toBe(1);
  });

  it("почта: письмо -> запись, вложение -> файл", async () => {
    const [src] = await sql()`insert into sources (kind, title, block_id, config) values ('mail', 'Почта', 'leads', ${sql().json({ map: { name: "subject", email: "from", note: "text" } } as never)}) returning *`;
    const r = await ingest(src as never, [
      { values: { subject: "Счёт", from: "c@d.pl", text: "Во вложении", name: "C" }, files: [{ name: "inv.csv", bytes: Buffer.from("a;b\n1;2") }, { name: "virus.exe", bytes: Buffer.from("MZ") }] },
    ]);
    expect(r).toEqual({ added: 1, errors: [] });
    const [rec] = await sql()`select data from block_records where data->>'name' = 'Счёт'`;
    expect(rec.data).toMatchObject({ email: "c@d.pl", note: "Во вложении" });
    const [f] = await sql()`select name, source from files where id = ${rec.data.doc}`;
    expect(f).toMatchObject({ name: "inv.csv", source: "mail" });
  });
});
