import { beforeAll, describe, expect, it } from "vitest";
import { computeTotals, deleteRecord, getRecord, listRecords, refUsage, resolveRefs, saveRecord, setRecordStage } from "@/core/declarative/records";
import { getBlock, installDeclarativeBlocks, saveDeclarativeBlock } from "@/core/registry";
import { checkSpec, specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

// Цепочка: Владельцы ← Машины ← Ремонты; у ремонта две связи на «Сотрудников» (мастер и приёмщик),
// у сотрудника - связь на самого себя (руководитель). Итоги считаются по цепочке на каждом уровне.
const staff: BlockSpec = {
  format: 1, id: "staff", title: "Сотрудники", version: "1.0.0", item: { name: "Сотрудник", plural: "Сотрудники" },
  fields: [{ key: "name", label: "Имя", type: "text", required: true }, { key: "boss", label: "Руководитель", type: "ref", ref: "staff" }],
  title_field: "name",
  totals: [{ key: "team", label: "Подчинённых", op: "count", block: "staff", link: "boss" }],
};
const owners: BlockSpec = {
  format: 1, id: "owners", title: "Владельцы", version: "1.0.0", item: { name: "Владелец", plural: "Владельцы" },
  fields: [{ key: "name", label: "Имя", type: "text", required: true }],
  title_field: "name",
  totals: [{ key: "cars", label: "Машин", op: "count", block: "cars", link: "owner" }],
};
const cars: BlockSpec = {
  format: 1, id: "cars", title: "Машины", version: "1.0.0", item: { name: "Машина", plural: "Машины" },
  fields: [{ key: "plate", label: "Номер", type: "text", required: true }, { key: "owner", label: "Владелец", type: "ref", ref: "owners", required: true }],
  title_field: "plate",
  totals: [
    { key: "debt", label: "Долг", op: "sum", block: "repairs", link: "car", value: "price", where: { paid: false } },
    { key: "open", label: "В работе", op: "count", block: "repairs", link: "car", stages: ["accepted", "in_work"] },
    { key: "all", label: "Всего ремонтов", op: "count", block: "repairs", link: "car" },
  ],
};
const repairs: BlockSpec = {
  format: 1, id: "repairs", title: "Ремонты", version: "1.0.0", item: { name: "Ремонт", plural: "Ремонты" },
  fields: [
    { key: "title", label: "Работа", type: "text", required: true },
    { key: "car", label: "Машина", type: "ref", ref: "cars", required: true },
    { key: "master", label: "Мастер", type: "ref", ref: "staff" },
    { key: "receiver", label: "Приёмщик", type: "ref", ref: "staff" },
    { key: "price", label: "Цена", type: "number" },
    { key: "paid", label: "Оплачено", type: "checkbox" },
  ],
  title_field: "title",
  statuses: [{ key: "accepted", label: "Принят" }, { key: "in_work", label: "В работе" }, { key: "done", label: "Выдан" }],
};

const ok = (r: { ok: boolean; id?: string; errors?: unknown }) => {
  if (!r.ok || !r.id) throw new Error("не сохранилось: " + JSON.stringify(r.errors));
  return r.id;
};
const totals = async (spec: BlockSpec, id: string) => Object.fromEntries((await computeTotals(spec, id)).map((t) => [t.key, t.value]));

describe("сложные связи и итоги", () => {
  useTestDb();
  let anna = "", boris = "", vera = "", owner = "", car = "", car2 = "";

  beforeAll(async () => {
    const all = [staff, owners, cars, repairs];
    for (const b of all) expect(checkSpec(b, { takenIds: [], takenPaths: [], knownBlocks: all.map((x) => x.id), specs: Object.fromEntries(all.map((x) => [x.id, x])) })).toMatchObject({ ok: true });
    await installDeclarativeBlocks(all.map((b) => ({ manifest: specToManifest(b), spec: b })));
    anna = ok(await saveRecord(staff, { data: { name: "Анна" } }));
    boris = ok(await saveRecord(staff, { data: { name: "Борис", boss: anna } }));
    vera = ok(await saveRecord(staff, { data: { name: "Вера", boss: anna } }));
    owner = ok(await saveRecord(owners, { data: { name: "Иванов" } }));
    car = ok(await saveRecord(cars, { data: { plate: "WA 12345", owner } }));
    car2 = ok(await saveRecord(cars, { data: { plate: "KR 777", owner } }));
  });

  it("блоки плана ставятся и включаются вместе", async () => {
    for (const id of ["staff", "owners", "cars", "repairs"]) expect((await getBlock(id))?.status).toBe("active");
  });

  it("связь на себя: руководитель - запись того же блока; итог «подчинённых» по ней", async () => {
    expect(await totals(staff, anna)).toEqual({ team: 2 });
    expect(await totals(staff, boris)).toEqual({ team: 0 });
    // запись на саму себя - не мешает её удалить
    const solo = ok(await saveRecord(staff, { data: { name: "Глеб" } }));
    ok(await saveRecord(staff, { id: solo, data: { name: "Глеб", boss: solo } }));
    expect(await deleteRecord(staff, solo)).toEqual({ ok: true });
  });

  it("две связи на один блок: у каждой свои названия, удаление учитывает обе", async () => {
    const r = ok(await saveRecord(repairs, { data: { title: "Тормоза", car, master: boris, receiver: vera, price: 400, paid: false }, stage: "in_work" }));
    const refs = await resolveRefs(repairs, [(await getRecord(repairs, r))!.data]);
    expect(refs[boris]?.title).toBe("Борис");
    expect(refs[vera]?.title).toBe("Вера");
    const usage = await refUsage(staff, vera);
    expect(usage.map((u) => [u.block_id, u.field_label, u.count])).toEqual([["repairs", "Приёмщик", 1]]);
    expect((await deleteRecord(staff, vera)).ok).toBe(false);
  });

  it("итоги следят за правкой, сменой статуса и удалением", async () => {
    const oil = ok(await saveRecord(repairs, { data: { title: "Масло", car, price: 150.5, paid: false } }));
    const tyres = ok(await saveRecord(repairs, { data: { title: "Шины", car, price: 900, paid: true }, stage: "done" }));
    ok(await saveRecord(repairs, { data: { title: "Чужая машина", car: car2, price: 5000, paid: false } }));
    expect(await totals(cars, car)).toEqual({ debt: 550.5, open: 2, all: 3 });

    // правка цены и оплаты
    ok(await saveRecord(repairs, { id: oil, data: { title: "Масло", car, price: 200, paid: true } }));
    expect(await totals(cars, car)).toEqual({ debt: 400, open: 2, all: 3 });
    // смена статуса
    expect(await setRecordStage(repairs, oil, "done")).toMatchObject({ ok: true });
    expect(await totals(cars, car)).toEqual({ debt: 400, open: 1, all: 3 });
    // ремонт переехал на другую машину
    ok(await saveRecord(repairs, { id: tyres, data: { title: "Шины", car: car2, price: 900, paid: true } }));
    expect(await totals(cars, car)).toEqual({ debt: 400, open: 1, all: 2 });
    expect(await totals(cars, car2)).toEqual({ debt: 5000, open: 1, all: 2 });
    // удаление
    expect(await deleteRecord(repairs, oil)).toEqual({ ok: true });
    expect(await totals(cars, car)).toEqual({ debt: 400, open: 1, all: 1 });
    // верхний уровень цепочки
    expect(await totals(owners, owner)).toEqual({ cars: 2 });
  });

  it("цепочка удаляется только снизу вверх", async () => {
    expect((await deleteRecord(owners, owner)).ok).toBe(false); // есть машины
    expect((await deleteRecord(cars, car)).ok).toBe(false); // есть ремонты
    for (const r of await listRecords(repairs)) expect(await deleteRecord(repairs, r.id)).toEqual({ ok: true });
    expect(await deleteRecord(cars, car)).toEqual({ ok: true });
    expect(await deleteRecord(cars, car2)).toEqual({ ok: true });
    expect(await deleteRecord(owners, owner)).toEqual({ ok: true });
    expect(await totals(staff, anna)).toEqual({ team: 2 });
  });

  it("план ставится целиком или никак: ошибка на втором блоке - первого тоже нет", async () => {
    await sql()`insert into blocks (id, title, manifest, status, config, kind) values ('builtin', 'Встроенный', ${sql().json({ id: "builtin", title: "Встроенный", version: "1.0.0" } as never)}, 'inactive', '{}'::jsonb, 'code') on conflict do nothing`;
    const fresh: BlockSpec = { ...owners, id: "fresh", title: "Новый", totals: [] };
    const clash: BlockSpec = { ...owners, id: "builtin", title: "Подмена", totals: [] };
    await expect(installDeclarativeBlocks([fresh, clash].map((b) => ({ manifest: specToManifest(b), spec: b })))).rejects.toThrow("встроен в CMS");
    expect(await getBlock("fresh")).toBeNull();
    expect((await getBlock("builtin"))?.title).toBe("Встроенный");
  });
});
