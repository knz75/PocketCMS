import { beforeAll, describe, expect, it } from "vitest";
import { deleteRecord, getRecord, listRecords, refOptions, refUsage, resolveRefs, saveRecord, setRecordStage, stageCounts } from "@/core/declarative/records";
import { removeDeclarativeBlock, saveDeclarativeBlock } from "@/core/registry";
import { specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { matchRef } from "@/core/declarative/master";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

// Маленький автосервис: клиенты и ремонты со статусами.
const clients: BlockSpec = {
  format: 1, id: "clients", title: "Клиенты", version: "1.0.0", item: { name: "Клиент", plural: "Клиенты" },
  fields: [{ key: "name", label: "Имя", type: "text", required: true }, { key: "phone", label: "Телефон", type: "phone" }],
  title_field: "name", order: "title",
};
const repairs: BlockSpec = {
  format: 1, id: "repairs", title: "Ремонты", version: "1.0.0", item: { name: "Ремонт", plural: "Ремонты" },
  fields: [
    { key: "title", label: "Что ремонтируем", type: "text", required: true },
    { key: "client", label: "Клиент", type: "ref", ref: "clients", required: true },
    { key: "price", label: "Цена", type: "number" },
  ],
  title_field: "title",
  statuses: [{ key: "accepted", label: "Принят" }, { key: "waiting_parts", label: "Ждём запчасти" }, { key: "ready", label: "Готов" }],
};
const lastEvent = async () => (await sql()`select type, payload from events order by id desc limit 1`)[0];

describe("связи и статусы в базе", () => {
  useTestDb();
  let ivanov = "", petrov = "";
  beforeAll(async () => {
    for (const b of [clients, repairs]) await saveDeclarativeBlock(specToManifest(b), b);
    const a = await saveRecord(clients, { data: { name: "Иванов Пётр", phone: "+48 600 100 200" } });
    const b = await saveRecord(clients, { data: { name: "Петров Олег" } });
    if (!a.ok || !b.ok) throw new Error("клиенты не сохранились");
    ivanov = a.id;
    petrov = b.id;
  });

  it("связь: только существующая запись нужного блока", async () => {
    expect(await saveRecord(repairs, { data: { title: "Тормоза", client: "Иванов" } })).toMatchObject({ ok: false, errors: [{ field: "client", message: "Выберите запись из списка" }] });
    expect(await saveRecord(repairs, { data: { title: "Тормоза", client: "11111111-2222-3333-4444-555555555555" } })).toMatchObject({ ok: false, errors: [{ field: "client" }] });
    const other = await saveRecord(repairs, { data: { title: "Не клиент", client: ivanov } });
    if (!other.ok) throw new Error();
    // id ремонта - существующая запись, но не из блока «Клиенты»
    expect(await saveRecord(repairs, { data: { title: "Тормоза", client: other.id } })).toMatchObject({ ok: false, errors: [{ field: "client" }] });
    expect(await saveRecord(repairs, { data: { title: "Тормоза" } })).toMatchObject({ ok: false, errors: [{ field: "client", message: "Заполните поле" }] });
    await deleteRecord(repairs, other.id);
  });

  it("новая запись получает первый статус; неизвестный статус - ошибка", async () => {
    const r = await saveRecord(repairs, { data: { title: "Opel Astra - подвеска", client: ivanov } });
    if (!r.ok) throw new Error();
    expect((await getRecord(repairs, r.id))!.stage).toBe("accepted");
    expect(r.event.payload).toMatchObject({ stage: "accepted" });
    expect(await saveRecord(repairs, { id: r.id, data: { title: "x", client: ivanov }, stage: "lost" })).toMatchObject({ ok: false, errors: [{ field: "_stage", message: "Такого статуса нет" }] });
  });

  it("смена статуса: событие status_changed с from/to; без смены - без события", async () => {
    const r = await saveRecord(repairs, { data: { title: "Audi - сцепление", client: petrov } });
    if (!r.ok) throw new Error();
    await saveRecord(repairs, { id: r.id, data: { title: "Audi - сцепление", client: petrov }, stage: "waiting_parts" });
    expect(await lastEvent()).toMatchObject({ type: "repairs.status_changed", payload: { id: r.id, from: "accepted", to: "waiting_parts" } });
    await saveRecord(repairs, { id: r.id, data: { title: "Audi - сцепление, диск", client: petrov } });
    expect((await getRecord(repairs, r.id))!.stage).toBe("waiting_parts"); // статус не сбрасывается при правке
    expect((await lastEvent()).type).toBe("repairs.updated");
    expect(await setRecordStage(repairs, r.id, "ready")).toEqual({ ok: true });
    expect(await lastEvent()).toMatchObject({ type: "repairs.status_changed", payload: { from: "waiting_parts", to: "ready" } });
    expect((await setRecordStage(repairs, r.id, "nope")).ok).toBe(false);
    expect((await setRecordStage(clients, ivanov, "ready")).ok).toBe(false); // у клиентов статусов нет
  });

  it("отбор и подсчёт по статусам", async () => {
    const counts = await stageCounts(repairs);
    expect(counts).toMatchObject({ accepted: 1, ready: 1 });
    const ready = await listRecords(repairs, { stage: "ready" });
    expect(ready.map((r) => r.data.title)).toEqual(["Audi - сцепление, диск"]);
  });

  it("у блока без статусов stage пустой", async () => {
    expect((await getRecord(clients, ivanov))!.stage).toBeNull();
  });

  it("названия связанных записей; ссылка - только если у блока есть страницы", async () => {
    const rows = (await listRecords(repairs)).map((r) => r.data);
    const refs = await resolveRefs(repairs, rows);
    expect(refs[ivanov]).toEqual({ title: "Иванов Пётр", href: null });
    const withSite = { ...clients, site: { path: "klienty", title: "Клиенты", detail: true } };
    await saveDeclarativeBlock(specToManifest(withSite), withSite);
    await sql()`update blocks set status = 'active' where id = 'clients'`;
    expect((await resolveRefs(repairs, rows))[ivanov]).toEqual({ title: "Иванов Пётр", href: "/klienty/ivanov-petr" });
    await sql()`update blocks set status = 'inactive' where id = 'clients'`;
    await saveDeclarativeBlock(specToManifest(clients), clients);
  });

  it("варианты для формы - записи связанного блока по алфавиту", async () => {
    expect((await refOptions(repairs, "client")).map((o) => o.title)).toEqual(["Иванов Пётр", "Петров Олег"]);
    expect(await refOptions(repairs, "title")).toEqual([]);
  });

  it("связанные записи у клиента", async () => {
    const u = await refUsage(clients, ivanov);
    expect(u).toHaveLength(1);
    expect(u[0]).toMatchObject({ block_id: "repairs", block_title: "Ремонты", field_label: "Клиент", count: 1, items: [{ title: "Opel Astra - подвеска" }] });
  });

  it("клиента с ремонтами удалить нельзя; без ремонтов - можно", async () => {
    const d = await deleteRecord(clients, ivanov);
    expect(d.ok).toBe(false);
    expect(d.error).toContain("«Ремонты» (1)");
    expect(await getRecord(clients, ivanov)).not.toBeNull();
    const lonely = await saveRecord(clients, { data: { name: "Сидоров" } });
    if (!lonely.ok) throw new Error();
    expect(await deleteRecord(clients, lonely.id)).toEqual({ ok: true });
  });

  it("блок, на который ссылаются, удалить нельзя", async () => {
    await expect(removeDeclarativeBlock("clients")).rejects.toThrow("ссылается «Ремонты»");
    expect(await removeDeclarativeBlock("repairs")).toBeGreaterThan(0);
    expect(await removeDeclarativeBlock("clients")).toBe(2);
  });
});

describe("ИИ-мастер: выбор связанной записи по названию", () => {
  const opts = [{ id: "a1", title: "Иванов Пётр" }, { id: "b2", title: "Петров Олег" }, { id: "c3", title: "Петров Иван" }];
  it("точное совпадение без учёта регистра", () => expect(matchRef("иванов пётр", opts)).toBe("a1"));
  it("единственное частичное совпадение", () => expect(matchRef("Иванов", opts)).toBe("a1"));
  it("неоднозначно или нет совпадения - пусто, выберет человек", () => {
    expect(matchRef("Петров", opts)).toBeNull();
    expect(matchRef("Сидоров", opts)).toBeNull();
    expect(matchRef(null, opts)).toBeNull();
  });
});
