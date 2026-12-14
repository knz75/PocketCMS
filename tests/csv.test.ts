import { beforeAll, describe, expect, it } from "vitest";
import { specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { saveDeclarativeBlock } from "@/core/registry";
import { saveRecord } from "@/core/declarative/records";
import { decodeCsv, exportCsv, importCsv, parseCsv } from "@/core/declarative/csv";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

const clients: BlockSpec = {
  format: 1, id: "clients", title: "Клиенты", version: "1.0.0", item: { name: "Клиент", plural: "Клиенты" },
  fields: [{ key: "name", label: "Имя", type: "text", required: true }], title_field: "name",
};
const cars: BlockSpec = {
  format: 1, id: "cars", title: "Машины", version: "1.0.0", item: { name: "Машина", plural: "Машины" },
  fields: [
    { key: "model", label: "Модель", type: "text", required: true },
    { key: "owner", label: "Владелец", type: "ref", ref: "clients" },
    { key: "price", label: "Цена", type: "number" },
    { key: "vip", label: "VIP", type: "checkbox" },
    { key: "fuel", label: "Топливо", type: "select", options: ["Бензин", "Дизель"] },
    { key: "next", label: "Следующее ТО", type: "date" },
    { key: "note", label: "Заметка", type: "textarea" },
  ],
  title_field: "model",
  statuses: [{ key: "new", label: "Новая" }, { key: "done", label: "Готово" }],
};

describe("таблицы CSV", () => {
  useTestDb();
  beforeAll(async () => {
    for (const b of [clients, cars]) await saveDeclarativeBlock(specToManifest(b), b);
    const c = await saveRecord(clients, { data: { name: "Пётр Иванов" } });
    if (!c.ok) throw new Error();
    await saveRecord(cars, { data: { model: "Audi; A4", owner: c.id, price: 1200.5, vip: true, fuel: "Дизель", next: "2027-03-01", note: '=HYPERLINK("x")\nвторая строка' }, stage: "done" });
  });

  it("выгрузка: BOM, «;», названия колонок, связь - названием, статус - словом, формулы обезврежены", async () => {
    const csv = await exportCsv(cars);
    expect(csv.startsWith("\uFEFFМодель;Владелец;Цена;VIP;Топливо;Следующее ТО;Заметка;Статус\r\n")).toBe(true);
    expect(csv).toContain('"Audi; A4";Пётр Иванов;1200,5;да;Дизель;2027-03-01;"\'=HYPERLINK(""x"")\nвторая строка";Готово');
  });

  it("выгрузку можно загрузить обратно (круг), дубли по названию пропускаются", async () => {
    const csv = await exportCsv(cars);
    const plan = await importCsv(cars, csv.replace(/^\uFEFF/, ""));
    expect(plan.ok && plan.plan).toMatchObject({ total: 1, ok: 0, bad: 0, duplicates: 1 });
    const again = await importCsv(cars, csv, { commit: true, skipDuplicates: false });
    expect(again.ok && again.added).toBe(1);
    const rows = await sql()`select data, stage from block_records where block_id = 'cars' order by created_at`;
    expect(rows[1].data).toEqual(rows[0].data);
    expect(rows[1].stage).toBe("done");
  });

  it("разбор: кавычки, переносы, разные разделители; кодировка Windows-1251", () => {
    expect(parseCsv('a,b\n"x, y","z ""q"""\n')).toEqual([["a", "b"], ["x, y", 'z "q"']]);
    expect(parseCsv("a\tb\r\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv("a;b\n\n1;2\n")).toEqual([["a", "b"], ["1", "2"]]);
    const cp1251 = Buffer.from([0xc8, 0xec, 0xff, 0x0a, 0xc0, 0xed, 0xed, 0xe0]); // "Имя\nАнна"
    expect(decodeCsv(cp1251)).toBe("Имя\nАнна");
    expect(decodeCsv(Buffer.from("\uFEFFИмя", "utf8"))).toBe("Имя");
  });

  it("проверка строк: понятные ошибки, числа и даты по-европейски, ничего не сохраняется без подтверждения", async () => {
    const text = [
      "модель;владелец;цена;vip;топливо;следующее то;лишняя колонка;статус",
      "BMW;пётр иванов;1 200,50 zł;Да;дизель;05.04.2027;x;Новая",
      ";;;;;;;",
      "Opel;Нет Такого;абв;нет;Газ;31.02.2027;;В пути",
    ].join("\n");
    const r = await importCsv(cars, text);
    if (!r.ok) throw new Error(r.error);
    expect(r.plan.columns.find((c) => c.header === "лишняя колонка")?.field).toBeNull();
    expect(r.plan.total).toBe(2); // пустая строка пропущена
    expect(r.plan.ok).toBe(1);
    expect(r.plan.rows[1].errors).toEqual([
      "Владелец: «Нет Такого» не найдено",
      "Статус: «В пути» - такого нет",
      "Цена: нужно число",
      "Топливо: выберите вариант из списка",
      "Следующее ТО: дата в формате гггг-мм-дд",
    ]);
    expect(await sql()`select 1 from block_records where data->>'model' = 'BMW'`).toHaveLength(0);
    const c = await importCsv(cars, text, { commit: true });
    expect(c.ok && c.added).toBe(1);
    const [bmw] = await sql()`select data, stage from block_records where data->>'model' = 'BMW'`;
    expect(bmw.data).toMatchObject({ price: 1200.5, vip: true, fuel: "Дизель", next: "2027-04-05" });
    expect(bmw.stage).toBe("new");
    // одно общее событие вместо события на каждую запись (уведомления не засыпают сообщениями)
    const ev = await sql()`select type, payload from events where type like 'cars.%' order by id desc limit 1`;
    expect(ev[0]).toMatchObject({ type: "cars.imported", payload: { count: 1 } });
  });

  it("без колонки с названием и без строк - понятный отказ", async () => {
    expect(await importCsv(cars, "Цена\n100")).toMatchObject({ ok: false, error: expect.stringContaining("Нет колонки «Модель»") });
    expect(await importCsv(cars, "Модель\n")).toMatchObject({ ok: false });
  });
});
