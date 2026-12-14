import { beforeAll, describe, expect, it } from "vitest";
import { cleanData, deleteRecord, getRecord, getRecordBySlug, listRecords, saveRecord, setRecordStatus } from "@/core/declarative/records";
import { sql } from "@/core/db/pg";
import { saveDeclarativeBlock } from "@/core/registry";
import { specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { useTestDb } from "./db";
import { exampleBlock, spec } from "./fixtures";

describe("cleanData: значения приводятся к типу и проверяются", () => {
  const s = exampleBlock("works");
  const clean = (data: Record<string, unknown>) => cleanData(s, { title: "Навес", ...data });
  const err = (data: Record<string, unknown>) => Object.fromEntries(clean(data).errors.map((e) => [e.field, e.message]));

  it("правильная запись проходит, числа из строк, пробелы схлопываются", () => {
    const r = clean({ title: "  Навес   6x4 ", year: "2 024", price_from: "5490,5", kind: "Навес", client_phone: "+48 600 100 200" });
    expect(r.errors).toEqual([]);
    expect(r.data).toMatchObject({ title: "Навес 6x4", year: 2024, price_from: 5490.5, kind: "Навес", client_phone: "+48 600 100 200" });
  });
  it("чужие ключи отбрасываются - в базу попадает только описанное", () => {
    const r = clean({ evil: "<script>", __proto__x: 1, admin: true });
    expect(Object.keys(r.data).sort()).toEqual(s.fields.map((f) => f.key).sort());
  });
  it("пустое обязательное поле", () => {
    expect(err({ title: "   " }).title).toBe("Заполните поле");
    expect(cleanData(s, null).errors.map((e) => e.field)).toContain("title");
  });
  it("число: не число, меньше min, больше max", () => {
    expect(err({ year: "abc" }).year).toBe("Нужно число");
    expect(err({ year: 1800 }).year).toBe("Не меньше 1990");
    expect(err({ year: 3000 }).year).toBe("Не больше 2100");
    expect(err({ price_from: "Infinity" }).price_from).toBe("Нужно число");
  });
  it("выбор только из вариантов", () => {
    expect(err({ kind: "Бассейн" }).kind).toBe("Выберите вариант из списка");
  });
  it("телефон, длина текста, картинка", () => {
    expect(err({ client_phone: "позвоните мне" }).client_phone).toBe("Неверный телефон");
    expect(err({ title: "x".repeat(121) }).title).toBe("Не длиннее 120 символов");
    expect(err({ photo: "../../etc/passwd" }).photo).toBe("Неверная картинка");
  });
  it("дата, ссылка, e-mail, галочка", () => {
    const s2 = spec({
      fields: [
        { key: "title", label: "Название", type: "text", required: true },
        { key: "d", label: "Дата", type: "date" },
        { key: "u", label: "Ссылка", type: "url" },
        { key: "e", label: "Почта", type: "email" },
        { key: "c", label: "Галочка", type: "checkbox" },
      ],
      image_field: undefined,
      site: undefined,
    });
    const bad = cleanData(s2, { title: "x", d: "2024-13-45", u: "javascript:alert(1)", e: "not-mail" });
    expect(Object.fromEntries(bad.errors.map((e) => [e.field, e.message]))).toEqual({
      d: "Дата в формате ГГГГ-ММ-ДД",
      u: "Ссылка должна начинаться с http:// или https://",
      e: "Неверный e-mail",
    });
    const good = cleanData(s2, { title: "x", d: "2024-05-01", u: "https://example.com/a", e: "a@b.pl", c: "on" });
    expect(good.errors).toEqual([]);
    expect(good.data.c).toBe(true);
    expect(cleanData(s2, { title: "x" }).data.c).toBe(false);
  });
});

describe("записи в базе", () => {
  useTestDb();
  const s = exampleBlock("works");
  const install = (b: BlockSpec) => saveDeclarativeBlock(specToManifest(b), b);
  beforeAll(async () => {
    await install(s);
    for (const id of ["other", "abc", "manual"]) await install({ ...s, id, site: undefined });
  });

  it("создание: адрес из названия, событие на шину", async () => {
    const r = await saveRecord(s, { data: { title: "Навес 6x4", year: 2024 } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.event).toEqual({ type: "works.created", payload: { id: r.id } });
    const row = await getRecord(s, r.id);
    expect(row).toMatchObject({ slug: "naves-6x4", status: "published", data: { title: "Навес 6x4", year: 2024 } });
    const [ev] = await sql()`select type, payload from events order by id desc limit 1`;
    expect(ev).toMatchObject({ type: "works.created", payload: { id: r.id } });
  });

  it("одинаковые названия получают разные адреса", async () => {
    const a = await saveRecord(s, { data: { title: "Беседка" } });
    const b = await saveRecord(s, { data: { title: "Беседка" } });
    if (!a.ok || !b.ok) throw new Error("не сохранилось");
    expect((await getRecord(s, a.id))!.slug).toBe("besedka");
    expect((await getRecord(s, b.id))!.slug).toBe("besedka-2");
  });

  it("ошибки проверки - в базу ничего не пишется", async () => {
    const before = (await listRecords(s)).length;
    const r = await saveRecord(s, { data: { title: "", year: "abc" } });
    expect(r.ok).toBe(false);
    expect((await listRecords(s)).length).toBe(before);
  });

  it("картинка должна быть в медиатеке", async () => {
    const r = await saveRecord(s, { data: { title: "С фото", photo: "11111111-2222-3333-4444-555555555555" } });
    expect(r).toMatchObject({ ok: false, errors: [{ field: "photo", message: "Картинка не найдена - загрузите заново" }] });
  });

  it("изменение: тот же id, событие updated; несуществующая запись - ошибка", async () => {
    const c = await saveRecord(s, { data: { title: "Забор" } });
    if (!c.ok) throw new Error();
    const u = await saveRecord(s, { id: c.id, data: { title: "Забор 20 м" } });
    expect(u).toMatchObject({ ok: true, id: c.id, event: { type: "works.updated" } });
    expect((await getRecord(s, c.id))!.data.title).toBe("Забор 20 м");
    const ghost = await saveRecord(s, { id: "00000000-0000-0000-0000-000000000001", data: { title: "x" } });
    expect(ghost.ok).toBe(false);
  });

  it("черновик не виден на сайте, публикация показывает", async () => {
    const r = await saveRecord(s, { data: { title: "Секретный навес" }, status: "draft" });
    if (!r.ok) throw new Error();
    expect(await getRecordBySlug(s, "sekretnyy-naves")).toBeNull();
    expect((await listRecords(s, { publishedOnly: true })).some((x) => x.id === r.id)).toBe(false);
    expect(await setRecordStatus(s, r.id, "published")).toBe(true);
    expect((await getRecordBySlug(s, "sekretnyy-naves"))?.id).toBe(r.id);
  });

  it("записи разных блоков не смешиваются", async () => {
    const other = { ...s, id: "other" };
    await saveRecord(other, { data: { title: "Чужая" } });
    expect((await listRecords(s)).some((x) => x.data.title === "Чужая")).toBe(false);
    expect((await listRecords(other)).length).toBe(1);
  });

  it("порядок: по алфавиту и вручную", async () => {
    const t = spec({ id: "abc", order: "title", site: undefined, image_field: undefined });
    for (const title of ["Вишня", "арбуз", "Банан"]) await saveRecord(t, { data: { title } });
    expect((await listRecords(t)).map((r) => r.data.title)).toEqual(["арбуз", "Банан", "Вишня"]);
    const m = { ...t, id: "manual", order: "manual" as const };
    await saveRecord(m, { data: { title: "Третий" }, sort: 30 });
    await saveRecord(m, { data: { title: "Первый" }, sort: 10 });
    expect((await listRecords(m)).map((r) => r.data.title)).toEqual(["Первый", "Третий"]);
  });

  it("удаление: событие deleted; чужой или кривой id - ничего не делает", async () => {
    const r = await saveRecord(s, { data: { title: "На удаление" } });
    if (!r.ok) throw new Error();
    expect((await deleteRecord({ ...s, id: "other" }, r.id)).ok).toBe(false);
    expect((await deleteRecord(s, "1; drop table block_records")).ok).toBe(false);
    expect(await deleteRecord(s, r.id)).toEqual({ ok: true });
    expect(await getRecord(s, r.id)).toBeNull();
    const [ev] = await sql()`select type from events order by id desc limit 1`;
    expect(ev.type).toBe("works.deleted");
  });
});
