import { describe, expect, it } from "vitest";
import { checkSpec, publicFields, specEvents, specToManifest } from "@/core/declarative/spec";
import { exampleBlock, spec, withField } from "./fixtures";

const errorsOf = (raw: unknown, ctx?: Parameters<typeof checkSpec>[1]) => {
  const r = checkSpec(raw, ctx);
  if (r.ok) throw new Error("ожидалась ошибка, а описание принято");
  return r.errors;
};
const messages = (raw: unknown, ctx?: Parameters<typeof checkSpec>[1]) => errorsOf(raw, ctx).map((e) => `${e.field}: ${e.message}`).join("\n");

describe("checkSpec: правильные описания принимаются", () => {
  it("примеры из комплекта CMS", () => {
    expect(checkSpec(exampleBlock("works")).ok).toBe(true);
    expect(checkSpec(exampleBlock("reviews")).ok).toBe(true);
  });
  it("минимальный блок без сайта и ИИ", () => {
    const s = spec();
    delete s.site;
    delete s.image_field;
    expect(checkSpec(s).ok).toBe(true);
  });
  it("все типы полей", () => {
    const types = ["text", "textarea", "richtext", "number", "image", "select", "checkbox", "date", "url", "email", "phone"] as const;
    const s = spec({
      fields: [{ key: "title", label: "Название", type: "text", required: true }, ...types.map((t, i) => ({ key: `f${i}`, label: t, type: t, ...(t === "select" ? { options: ["a"] } : {}) }))],
      image_field: undefined,
      site: undefined,
    });
    expect(checkSpec(s)).toMatchObject({ ok: true });
  });
});

describe("checkSpec: схема (формат) отклоняет", () => {
  it("лишнее свойство - на любом уровне, понятным текстом", () => {
    expect(messages({ ...spec(), run: "rm -rf /" })).toContain("лишнее свойство");
    expect(messages(withField(spec(), 0, { onload: "x" }))).toContain("лишнее свойство");
    expect(messages(spec({ site: { path: "a", title: "b", script: "x" } as never }))).toContain("лишнее свойство");
  });
  it("не JSON-объект", () => {
    for (const bad of [null, 42, "block", [], undefined]) expect(checkSpec(bad).ok).toBe(false);
  });
  it("нет обязательных свойств", () => {
    const s = spec() as Partial<ReturnType<typeof spec>>;
    delete s.fields;
    expect(messages(s)).toContain("не хватает обязательного свойства fields");
  });
  it("неправильный id", () => {
    for (const id of ["A", "Услуги", "1abc", "a", "a b", "a_b", "x".repeat(41)]) expect(errorsOf(spec({ id })).some((e) => e.field === "id"), id).toBe(true);
  });
  it("неправильная версия", () => {
    expect(messages(spec({ version: "1.0" }))).toContain("версия в виде 1.0.0");
  });
  it("format другой версии", () => {
    expect(checkSpec(spec({ format: 2 as 1 })).ok).toBe(false);
  });
  it("неизвестный тип поля", () => {
    expect(messages(withField(spec(), 1, { type: "javascript" }))).toContain("недопустимое значение");
  });
  it("ключ поля не латиницей", () => {
    expect(checkSpec(withField(spec(), 1, { key: "цена" })).ok).toBe(false);
  });
  it("пустых полей и больше 30 полей нельзя", () => {
    expect(checkSpec(spec({ fields: [] })).ok).toBe(false);
    const many = Array.from({ length: 31 }, (_, i) => ({ key: `f${i}`, label: "x", type: "text" as const }));
    expect(checkSpec(spec({ fields: [{ key: "title", label: "Название", type: "text", required: true }, ...many] })).ok).toBe(false);
  });
  it("слишком длинные тексты", () => {
    expect(messages(spec({ title: "x".repeat(61) }))).toContain("слишком длинное");
    expect(checkSpec(spec({ ai: { instructions: "x".repeat(3001) } })).ok).toBe(false);
  });
  it("адрес раздела с недопустимыми символами", () => {
    for (const p of ["../admin", "a/b", "Uslugi", "", "-x"]) expect(checkSpec(spec({ site: { path: p, title: "x" } })).ok, p).toBe(false);
  });
});

describe("checkSpec: смысловые проверки", () => {
  it("поле описано дважды", () => {
    const s = spec();
    s.fields.push({ key: "price", label: "Ещё цена", type: "number" });
    expect(messages(s)).toContain("описано дважды");
  });
  it("select без вариантов и варианты не у select", () => {
    expect(messages(withField(spec(), 3, { options: undefined }))).toContain("нет вариантов");
    expect(messages(withField(spec(), 1, { options: ["1"] }))).toContain("options бывают только у select");
  });
  it("min больше max", () => {
    expect(messages(withField(spec(), 1, { min: 10, max: 5 }))).toContain("min больше max");
  });
  it("поле-название: существует, text, обязательное", () => {
    expect(messages(spec({ title_field: "nope" }))).toContain("Нет поля «nope»");
    expect(messages(spec({ title_field: "price" }))).toContain("должно быть типа text");
    expect(messages(withField(spec(), 0, { required: false }))).toContain("должно быть обязательным");
  });
  it("главная картинка должна быть полем-картинкой", () => {
    expect(messages(spec({ image_field: "price" }))).toContain("должно быть типа image");
    expect(messages(spec({ image_field: "nope" }))).toContain("должно быть типа image");
  });
  it("системные адреса заняты", () => {
    for (const p of ["admin", "api", "install", "login", "media", "catalog"]) expect(messages(spec({ site: { path: p, title: "x" } })), p).toContain("занят системой");
  });
  it("адрес другого блока занят", () => {
    expect(messages(spec(), { takenPaths: ["uslugi"] })).toContain("уже занят другим блоком");
  });
  it("встроенный блок нельзя подменить загрузкой", () => {
    expect(messages(spec({ id: "products" }), { takenIds: ["products", "pages"] })).toContain("не является загруженным");
  });
  it("карточка ссылается на несуществующее поле", () => {
    expect(messages(spec({ site: { path: "uslugi", title: "x", card: ["ghost"] } }))).toContain("несуществующее поле «ghost»");
  });
  it("собирает все ошибки сразу, а не первую", () => {
    const s = spec({ title_field: "nope", image_field: "price", site: { path: "admin", title: "x", card: ["ghost"] } });
    expect(errorsOf(s).length).toBeGreaterThanOrEqual(4);
  });
});

describe("манифест и события", () => {
  it("specToManifest: события, интерфейс, страницы, ИИ", () => {
    const m = specToManifest(exampleBlock("works"));
    expect(m.publishes).toEqual(["works.created", "works.updated", "works.deleted"]);
    expect(m.ui).toBe("list_form_master");
    expect(m.routes).toBe(30);
    expect(m.ai).toEqual({ optional: true });
    expect(m.subscribes).toEqual([]);
  });
  it("без ИИ и сайта - простая форма без страниц", () => {
    const s = spec();
    delete s.site;
    const m = specToManifest(s);
    expect(m.ui).toBe("list_form");
    expect(m.routes).toBeUndefined();
    expect(m.ai).toBeUndefined();
  });
  it("specEvents и publicFields", () => {
    expect(specEvents(spec())).toEqual(["services.created", "services.updated", "services.deleted"]);
    expect(publicFields(spec()).map((f) => f.key)).not.toContain("note");
  });
});

describe("связи и статусы в описании", () => {
  const withRef = (ref?: string) => {
    const s = spec();
    s.fields.push({ key: "client", label: "Клиент", type: "ref", ...(ref ? { ref } : {}) });
    return s;
  };
  it("поле-связь с установленным блоком и с самим собой", () => {
    expect(checkSpec(withRef("clients"), { knownBlocks: ["clients"] }).ok).toBe(true);
    expect(checkSpec(withRef("services"), { knownBlocks: [] }).ok).toBe(true);
  });
  it("связь без блока, ref не у связи, связь с неустановленным блоком", () => {
    expect(messages(withRef())).toContain("не указан блок");
    expect(messages(withField(spec(), 1, { ref: "clients" }))).toContain("ref бывает только у поля-связи");
    expect(messages(withRef("ghosts"), { knownBlocks: ["clients"] })).toContain("сначала установите его");
    expect(checkSpec(withRef("Клиенты")).ok).toBe(false);
  });
  it("статусы: правильные, дубли, меньше двух, неизвестный цвет", () => {
    const st = [{ key: "new", label: "Новый" }, { key: "done", label: "Готов", color: "green" as const }];
    expect(checkSpec(spec({ statuses: st, status_public: true })).ok).toBe(true);
    expect(messages(spec({ statuses: [st[0], { key: "new", label: "Ещё" }] }))).toContain("описан дважды");
    expect(checkSpec(spec({ statuses: [st[0]] })).ok).toBe(false);
    expect(checkSpec(spec({ statuses: [st[0], { key: "x", label: "X", color: "pink" as never }] })).ok).toBe(false);
    expect(messages(spec({ status_public: true }))).toContain("status_public без списка");
  });
  it("событие смены статуса есть только у блоков со статусами", () => {
    expect(specEvents(spec({ statuses: [{ key: "a", label: "A" }, { key: "b", label: "B" }] }))).toContain("services.status_changed");
    expect(specEvents(spec())).not.toContain("services.status_changed");
  });
});
