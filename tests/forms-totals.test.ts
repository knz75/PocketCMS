import { beforeAll, describe, expect, it } from "vitest";
import { checkSpec, specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { computeTotals, getRecord, lowWarnings, saveRecord, submitForm } from "@/core/declarative/records";
import { saveDeclarativeBlock } from "@/core/registry";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

const requests: BlockSpec = {
  format: 1, id: "requests", title: "Заявки", version: "1.0.0", item: { name: "Заявка", plural: "Заявки" },
  fields: [
    { key: "name", label: "Имя", type: "text", required: true },
    { key: "phone", label: "Телефон", type: "phone", required: true },
    { key: "comment", label: "Комментарий", type: "textarea" },
    { key: "note", label: "Заметка менеджера", type: "textarea", public: false },
  ],
  title_field: "name",
  statuses: [{ key: "new", label: "Новая" }, { key: "done", label: "Обработана" }],
  form: { title: "Заказать звонок", fields: ["name", "phone", "comment"], consent: "Согласен на обработку данных", path: "zayavka", menu: "Заявка" },
};
const clients: BlockSpec = {
  format: 1, id: "clients", title: "Клиенты", version: "1.0.0", item: { name: "Клиент", plural: "Клиенты" },
  fields: [{ key: "name", label: "Имя", type: "text", required: true }],
  title_field: "name",
  totals: [
    { key: "debt", label: "Долг", op: "sum", block: "repairs", link: "client", value: "price", where: { paid: false }, suffix: "zł", public: true },
    { key: "active", label: "В работе", op: "count", block: "repairs", link: "client", stages: ["accepted", "in_work"] },
    { key: "all", label: "Всего ремонтов", op: "count", block: "repairs", link: "client" },
  ],
};
const repairs: BlockSpec = {
  format: 1, id: "repairs", title: "Ремонты", version: "1.0.0", item: { name: "Ремонт", plural: "Ремонты" },
  fields: [
    { key: "title", label: "Работа", type: "text", required: true },
    { key: "client", label: "Клиент", type: "ref", ref: "clients" },
    { key: "price", label: "Цена", type: "number" },
    { key: "paid", label: "Оплачено", type: "checkbox" },
  ],
  title_field: "title",
  statuses: [{ key: "accepted", label: "Принят" }, { key: "in_work", label: "В работе" }, { key: "done", label: "Выдан" }],
};
const stock: BlockSpec = {
  format: 1, id: "stock", title: "Склад", version: "1.0.0", item: { name: "Товар", plural: "Товары" },
  fields: [{ key: "name", label: "Название", type: "text", required: true }, { key: "qty", label: "Остаток", type: "number", warn_below: 5, suffix: "шт" }],
  title_field: "name",
};
const msgs = (raw: unknown, ctx?: Parameters<typeof checkSpec>[1]) => {
  const r = checkSpec(raw, ctx);
  return r.ok ? "" : r.errors.map((e) => e.message).join("\n");
};

describe("описание: форма, итоги, «мало»", () => {
  it("правильные описания принимаются", () => {
    for (const b of [requests, clients, repairs, stock]) expect(checkSpec(b), b.id).toMatchObject({ ok: true });
    expect(checkSpec(clients, { specs: { repairs } }).ok).toBe(true);
    expect(specToManifest(requests).routes).toBe(30); // своя страница формы
  });
  it("форма: все обязательные поля, только простые типы, нет чужих полей и занятых адресов", () => {
    expect(msgs({ ...requests, form: { ...requests.form!, fields: ["name"] } })).toContain("«Телефон» должно быть в форме");
    expect(msgs({ ...requests, form: { ...requests.form!, fields: ["name", "phone", "ghost"] } })).toContain("несуществующее поле «ghost»");
    expect(msgs({ ...repairs, form: { title: "x", fields: ["title", "client"] } })).toContain("посетитель заполнить не может");
    expect(msgs({ ...requests, form: { ...requests.form!, path: "admin" } })).toContain("занят системой");
    expect(msgs(requests, { takenPaths: ["zayavka"] })).toContain("/zayavka уже занят");
    expect(msgs({ ...requests, form: { title: "x", fields: ["name", "phone"], menu: "Меню" } })).toContain("требует отдельной страницы");
  });
  it("итоги проверяются по описанию блока-источника", () => {
    const bad = { ...clients, totals: [{ key: "x", label: "X", op: "sum", block: "repairs", link: "title", value: "paid", stages: ["lost"], where: { ghost: 1 } }] };
    const m = msgs(bad, { specs: { repairs } });
    expect(m).toContain("нет поля-связи «title»");
    expect(m).toContain("должно быть числом");
    expect(m).toContain("нет статуса «lost»");
    expect(m).toContain("нет поля «ghost»");
    expect(msgs({ ...clients, totals: [{ key: "s", label: "S", op: "sum", block: "repairs", link: "client" }] })).toContain("нужно поле value");
    expect(msgs({ ...clients, totals: [{ key: "name", label: "S", op: "count", block: "repairs", link: "client" }] })).toContain("уже занят");
    // блок-источник ещё не установлен - описание принимается, итог покажет «—»
    expect(checkSpec(clients, { specs: {} }).ok).toBe(true);
  });
  it("warn_below только у числа", () => {
    expect(msgs({ ...stock, fields: [stock.fields[0], { key: "q", label: "Q", type: "text", warn_below: 1 }] })).toContain("только у числа");
  });
  it("метка «мало»", () => {
    expect(lowWarnings(stock, { name: "Болт", qty: 3 })).toEqual(["Остаток: 3 шт"]);
    expect(lowWarnings(stock, { name: "Болт", qty: 5 })).toEqual([]);
    expect(lowWarnings(stock, { name: "Болт", qty: null })).toEqual([]);
  });
});

describe("заявки с сайта и итоги в базе", () => {
  useTestDb();
  beforeAll(async () => {
    for (const b of [requests, clients, repairs]) await saveDeclarativeBlock(specToManifest(b), b);
  });

  it("заявка: только поля формы, черновик, первый статус, событие с источником", async () => {
    const r = await submitForm(requests, { name: "Анна", phone: "+48 500 600 700", comment: "Перезвоните", note: "взлом!", _consent: true });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const rec = await getRecord(requests, r.id);
    expect(rec).toMatchObject({ status: "draft", stage: "new", data: { name: "Анна", note: null } });
    const [ev] = await sql()`select type, payload from events order by id desc limit 1`;
    expect(ev).toMatchObject({ type: "requests.created", payload: { id: r.id, source: "site", stage: "new" } });
  });

  it("ошибки: обязательные поля, неверный телефон, нет согласия", async () => {
    const r = await submitForm(requests, { name: "", phone: "позвоните" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.fromEntries(r.errors.map((e) => [e.field, e.message]))).toEqual({ name: "Заполните поле", phone: "Неверный телефон", _consent: "Нужно ваше согласие" });
  });

  it("у блока без формы заявку не принять", async () => {
    expect((await submitForm(repairs, { title: "x" })).ok).toBe(false);
  });

  it("итоги клиента: сумма неоплаченного, количество в работе, всего", async () => {
    const c = await saveRecord(clients, { data: { name: "Иванов" } });
    const other = await saveRecord(clients, { data: { name: "Петров" } });
    if (!c.ok || !other.ok) throw new Error();
    const add = (title: string, client: string, price: number, paid: boolean, stage: string) => saveRecord(repairs, { data: { title, client, price, paid }, stage });
    await add("Тормоза", c.id, 400, false, "in_work");
    await add("Масло", c.id, 150.5, false, "done");
    await add("Шины", c.id, 900, true, "done");
    await add("Чужой", other.id, 5000, false, "accepted");
    const t = Object.fromEntries((await computeTotals(clients, c.id)).map((x) => [x.key, x.value]));
    expect(t).toEqual({ debt: 550.5, active: 1, all: 3 });
    const empty = Object.fromEntries((await computeTotals(clients, other.id)).map((x) => [x.key, x.value]));
    expect(empty).toEqual({ debt: 5000, active: 1, all: 1 });
  });

  it("источник итога не установлен - значение пустое, не ошибка", async () => {
    const orphan = { ...clients, totals: [{ key: "x", label: "X", op: "count" as const, block: "ghosts", link: "client" }] };
    const c = await saveRecord(clients, { data: { name: "Сидоров" } });
    if (!c.ok) throw new Error();
    expect(await computeTotals(orphan, c.id)).toEqual([{ key: "x", label: "X", value: null, suffix: undefined, public: false }]);
  });
});

describe("примеры из комплекта", () => {
  it("все примеры принимаются, итоги «Клиентов» сходятся с полями и статусами «Ремонтов»", async () => {
    const fs = await import("node:fs");
    const dir = "examples/blocks";
    const all = fs.readdirSync(dir).filter((f) => f.endsWith(".block.json")).map((f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8")) as BlockSpec);
    const specs = Object.fromEntries(all.map((b) => [b.id, b]));
    for (const b of all) {
      const r = checkSpec(b, { knownBlocks: all.map((x) => x.id), specs, takenPaths: all.filter((x) => x.id !== b.id).flatMap((x) => [x.site?.path, x.form?.path].filter(Boolean) as string[]) });
      expect(r.ok ? "" : r.errors.map((e) => e.message).join("; "), b.id).toBe("");
    }
    expect(specs.clients.totals?.length).toBe(3);
    expect(specs.requests.form?.path).toBe("zapis");
  });
});
