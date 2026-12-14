import { beforeAll, describe, expect, it } from "vitest";
import { saveDeclarativeBlock, setBlockStatus } from "@/core/registry";
import { specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { setSetting } from "@/core/db/settings";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

const requests: BlockSpec = {
  format: 1, id: "requests", title: "Заявки", version: "1.0.0", item: { name: "Заявка", plural: "Заявки" },
  fields: [{ key: "name", label: "Имя", type: "text", required: true }, { key: "phone", label: "Телефон", type: "phone", required: true }],
  title_field: "name",
  form: { title: "Заявка", fields: ["name", "phone"] },
};
const noForm: BlockSpec = { ...requests, id: "notes", title: "Заметки", form: undefined };

describe("приём заявок с сайта", () => {
  useTestDb();
  let POST: (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
  beforeAll(async () => {
    await setSetting("install_done", true);
    for (const b of [requests, noForm]) {
      await saveDeclarativeBlock(specToManifest(b), b);
      await setBlockStatus(b.id, "active");
    }
    POST = (await import("@/app/api/forms/[id]/route")).POST;
  });
  const send = (id: string, body: unknown, ip = "1.1.1.1") =>
    POST(new Request(`http://x/api/forms/${id}`, { method: "POST", headers: { "x-forwarded-for": ip }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  const count = async () => (await sql()`select count(*)::int n from block_records where block_id = 'requests'`)[0].n as number;
  const human = { data: { name: "Анна", phone: "+48 500 600 700" }, _hp: "", _t: 8000 };

  it("человек: заявка сохраняется", async () => {
    const r = await send("requests", human, "10.0.0.1");
    expect(r.status).toBe(200);
    expect(await count()).toBe(1);
  });
  it("бот: ловушка или слишком быстро - ответ «успешно», но ничего не сохраняется", async () => {
    expect((await send("requests", { ...human, _hp: "http://spam" }, "10.0.0.2")).status).toBe(200);
    expect((await send("requests", { ...human, _t: 300 }, "10.0.0.2")).status).toBe(200);
    expect(await count()).toBe(1);
  });
  it("ошибки заполнения - 422 с полями", async () => {
    const r = await send("requests", { ...human, data: { name: "" } }, "10.0.0.3");
    expect(r.status).toBe(422);
    expect((await r.json()).errors.map((e: { field: string }) => e.field)).toEqual(["name", "phone"]);
  });
  it("не больше 5 отправок за 10 минут с адреса", async () => {
    for (let i = 0; i < 5; i++) expect((await send("requests", human, "10.0.0.9")).status).toBe(200);
    expect((await send("requests", human, "10.0.0.9")).status).toBe(429);
    expect((await send("requests", human, "10.0.0.10")).status).toBe(200); // другой адрес - можно
  });
  it("нет формы, выключенный блок, слишком большое тело", async () => {
    expect((await send("notes", human)).status).toBe(404);
    expect((await send("ghost", human)).status).toBe(404);
    await setBlockStatus("requests", "inactive");
    expect((await send("requests", human, "10.0.0.20")).status).toBe(404);
    await setBlockStatus("requests", "active");
    expect((await send("requests", { ...human, data: { name: "x".repeat(30000) } }, "10.0.0.21")).status).toBe(413);
  });
});
