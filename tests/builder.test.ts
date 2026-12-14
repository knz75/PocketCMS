import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkSpec } from "@/core/declarative/spec";
import { spec } from "./fixtures";

// Настоящий ИИ не вызывается: structured() отдаёт заранее заданные ответы.
const structured = vi.fn();
vi.mock("@/core/llm", () => ({ structured: (...a: unknown[]) => structured(...a) }));
const { buildBlock, LLM_SCHEMA } = await import("@/core/declarative/builder");
const { validate } = await import("@/core/validator");

const F = (key: string, label: string, type: string, extra: Record<string, unknown> = {}) => ({
  key, label, type, required: false, hint: null, options: null, min: null, max: null, suffix: null, public: true, ref: null, warn_below: null, ...extra,
});
/** Ответ модели в строгом формате (все свойства есть, необязательные - null). */
const llmSpec = (o: Record<string, unknown> = {}) => ({
  id: "services",
  title: "Услуги",
  description: "Услуги компании",
  item: { name: "Услуга", plural: "Услуги" },
  fields: [F("title", "Название", "text", { required: true }), F("price", "Цена", "number", { suffix: "zł", min: 0 }), F("photo", "Фото", "image")],
  title_field: "title",
  image_field: "photo",
  order: "manual",
  site: { enabled: true, path: "uslugi", title: "Услуги", menu: "Услуги", intro: null, layout: "grid", card: ["price"], detail: true },
  ai: { enabled: true, instructions: "Цену не выдумывай.", example: null },
  statuses: [],
  status_public: false,
  form: { enabled: false, title: "", fields: [], button: null, success: null, consent: null, path: null, menu: null },
  totals: [],
  ...o,
});
const reply = (s: unknown, say = "Готово.") => ({ ok: true, data: { say, spec: s } });
const input = (o: Partial<Parameters<typeof buildBlock>[0]> = {}) => ({
  message: "Услуги с ценами", current: null, installed: null, takenIds: ["products", "pages", "theme"], takenPaths: [], language: "ru", ...o,
});

beforeEach(() => structured.mockReset());

describe("buildBlock: новый блок", () => {
  it("образец ответа модели проходит строгую схему", () => {
    expect(validate(LLM_SCHEMA, { say: "x", spec: llmSpec() })).toMatchObject({ ok: true });
    expect(validate(LLM_SCHEMA, { say: "x", spec: llmSpec({ form: { enabled: true, title: "Заявка", fields: ["title"], button: null, success: null, consent: "Да", path: "zayavka", menu: null }, totals: [{ key: "n", label: "N", op: "count", block: "x", link: "y", value: null, stages: [], where_field: null, where_value: null, suffix: null, public: false }] }) })).toMatchObject({ ok: true });
  });

  it("ответ модели становится правильным описанием блока", async () => {
    structured.mockResolvedValueOnce(reply(llmSpec()));
    const r = await buildBlock(input());
    if (!r.ok) throw new Error(r.error);
    expect(r.errors).toEqual([]);
    expect(checkSpec(r.spec).ok).toBe(true);
    expect(r.spec).toMatchObject({ format: 1, id: "services", version: "1.0.0", order: "manual", site: { path: "uslugi", card: ["price"] }, ai: { instructions: "Цену не выдумывай." } });
    // null из строгого ответа в описание не попадают
    expect(JSON.stringify(r.spec)).not.toContain("null");
    expect(r.spec.fields[0]).toEqual({ key: "title", label: "Название", type: "text", required: true });
    expect(structured).toHaveBeenCalledTimes(1);
    expect(structured.mock.calls[0][0]).toMatchObject({ block: "core", operation: "block_builder" });
  });

  it("мелочи исправляет код: латиница в ключах, обязательное название, лишнее в карточке", async () => {
    structured.mockResolvedValueOnce(
      reply(llmSpec({
        fields: [F("Название", "Название", "text"), F("Цена от", "Цена", "number"), F("photo", "Фото", "image")],
        title_field: "Название",
        site: { enabled: true, path: "Наши услуги", title: "Услуги", menu: null, intro: null, layout: "grid", card: ["Цена от", "ghost", "photo", "nazvanie"], detail: false },
      }))
    );
    const r = await buildBlock(input());
    if (!r.ok) throw new Error(r.error);
    expect(r.errors).toEqual([]);
    expect(r.spec.fields.map((f) => f.key)).toEqual(["nazvanie", "cena_ot", "photo"]);
    expect(r.spec.title_field).toBe("nazvanie");
    expect(r.spec.fields[0].required).toBe(true);
    expect(r.spec.site).toMatchObject({ path: "nashi-uslugi", card: ["cena_ot"] });
    expect(r.spec.site?.menu).toBeUndefined();
  });

  it("занятые id и адрес заменяются транслитом названия", async () => {
    structured.mockResolvedValueOnce(reply(llmSpec({ id: "products", site: { ...llmSpec().site, path: "catalog" } })));
    const r = await buildBlock(input());
    if (!r.ok) throw new Error(r.error);
    expect(r.spec.id).toBe("uslugi");
    expect(r.spec.site?.path).toBe("uslugi");
    expect(r.errors).toEqual([]);
  });

  it("если транслит тоже занят - добавляется номер", async () => {
    structured.mockResolvedValueOnce(reply(llmSpec({ id: "products" })));
    const r = await buildBlock(input({ takenIds: ["products", "uslugi"], takenPaths: ["uslugi"] }));
    if (!r.ok) throw new Error(r.error);
    expect(r.spec.id).toBe("products-2");
    expect(r.spec.site?.path).toBe("uslugi-2");
  });

  it("без сайта и без ИИ-помощника", async () => {
    structured.mockResolvedValueOnce(reply(llmSpec({ site: { ...llmSpec().site, enabled: false }, ai: { enabled: false, instructions: "x", example: null } })));
    const r = await buildBlock(input());
    if (!r.ok) throw new Error(r.error);
    expect(r.spec.site).toBeUndefined();
    expect(r.spec.ai).toBeUndefined();
  });
});

describe("buildBlock: исправление ошибок", () => {
  const broken = () => llmSpec({ fields: [...llmSpec().fields, F("kind", "Вид", "select")] }); // select без вариантов

  it("ошибки проверки уходят модели, второй ответ принимается", async () => {
    structured.mockResolvedValueOnce(reply(broken())).mockResolvedValueOnce(reply(llmSpec(), "Исправил."));
    const r = await buildBlock(input());
    if (!r.ok) throw new Error(r.error);
    expect(r.errors).toEqual([]);
    expect(r.say).toBe("Исправил.");
    expect(structured).toHaveBeenCalledTimes(2);
    const msgs = structured.mock.calls[1][0].messages as { role: string; content: string }[];
    expect(msgs.at(-1)!.content).toContain("не прошло проверку");
    expect(msgs.at(-1)!.content).toContain("нет вариантов");
  });

  it("исправление только одно: ошибки остаются видны, установить нельзя", async () => {
    structured.mockResolvedValue(reply(broken()));
    const r = await buildBlock(input());
    if (!r.ok) throw new Error(r.error);
    expect(structured).toHaveBeenCalledTimes(2);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(checkSpec(r.spec).ok).toBe(false);
  });

  it("ИИ недоступен сразу - понятный отказ", async () => {
    structured.mockResolvedValueOnce({ ok: false, reason: "disabled", error: "AI off" });
    expect(await buildBlock(input())).toEqual({ ok: false, reason: "disabled", error: "AI off" });
  });

  it("ИИ отвалился на исправлении - отдаётся первый вариант с ошибками", async () => {
    structured.mockResolvedValueOnce(reply(broken())).mockResolvedValueOnce({ ok: false, reason: "error", error: "timeout" });
    const r = await buildBlock(input());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.errors.length).toBeGreaterThan(0);
  });
});

describe("buildBlock: изменение установленного блока", () => {
  const installed = { ...spec(), version: "1.1.0" };

  it("id не меняется, версия растёт, текущее описание передаётся модели", async () => {
    structured.mockResolvedValueOnce(reply(llmSpec({ id: "something-else", fields: [...llmSpec().fields, F("area", "Площадь", "number")] })));
    const r = await buildBlock(input({ message: "добавь площадь", current: installed, installed, takenIds: ["products", "services"] }));
    if (!r.ok) throw new Error(r.error);
    expect(r.spec.id).toBe("services");
    expect(r.spec.version).toBe("1.2.0");
    expect(r.errors).toEqual([]);
    const user = structured.mock.calls[0][0].messages[0].content as string;
    expect(user).toContain("ТЕКУЩЕЕ ОПИСАНИЕ БЛОКА");
    expect(user).toContain('"id":"services"');
    expect(user).toContain("добавь площадь");
  });

  it("предупреждает, если убрано поле с данными", async () => {
    structured.mockResolvedValueOnce(reply(llmSpec({ id: "services" })));
    const r = await buildBlock(input({ current: installed, installed }));
    if (!r.ok) throw new Error(r.error);
    expect(r.say).toContain("Внимание: убраны поля");
    expect(r.say).toContain("«Вид»");
    expect(r.say).toContain("«Заметка»");
  });

  it("черновик (ещё не установлен) не повышает версию", async () => {
    structured.mockResolvedValueOnce(reply(llmSpec()));
    const r = await buildBlock(input({ current: spec(), installed: null }));
    if (!r.ok) throw new Error(r.error);
    expect(r.spec.version).toBe("1.0.0");
  });
});

describe("buildBlock: связи и статусы", () => {
  const blocks = [{ id: "clients", title: "Клиенты", item: "Клиент" }];
  const withRef = (ref: string | null, o: Record<string, unknown> = {}) =>
    llmSpec({ fields: [...llmSpec().fields, F("client", "Клиент", "ref", { ref })], ...o });

  it("связь с установленным блоком сохраняется, список блоков есть в подсказке ИИ", async () => {
    structured.mockResolvedValueOnce(reply(withRef("clients")));
    const r = await buildBlock(input({ blocks }));
    if (!r.ok) throw new Error(r.error);
    expect(r.errors).toEqual([]);
    expect(r.spec.fields.find((f) => f.key === "client")).toMatchObject({ type: "ref", ref: "clients" });
    expect(structured.mock.calls[0][0].system).toContain("- clients: «Клиенты»");
  });

  it("связь с несуществующим блоком становится обычным текстовым полем", async () => {
    structured.mockResolvedValueOnce(reply(withRef("cars")));
    const r = await buildBlock(input({ blocks }));
    if (!r.ok) throw new Error(r.error);
    expect(r.errors).toEqual([]);
    const f = r.spec.fields.find((x) => x.key === "client")!;
    expect(f.type).toBe("text");
    expect(f.ref).toBeUndefined();
  });

  it("связь блока с самим собой получает итоговый id после переименования", async () => {
    structured.mockResolvedValueOnce(reply(withRef("products", { id: "products" })));
    const r = await buildBlock(input({ blocks }));
    if (!r.ok) throw new Error(r.error);
    expect(r.spec.id).toBe("uslugi");
    expect(r.spec.fields.find((f) => f.key === "client")!.ref).toBe("uslugi");
    expect(r.errors).toEqual([]);
  });

  it("статусы: ключи латиницей, дубли убираются; меньше двух - статусов нет", async () => {
    structured.mockResolvedValueOnce(reply(llmSpec({ statuses: [{ key: "Новый", label: "Новый" }, { key: "done", label: "Готов" }, { key: "done", label: "Дубль" }], status_public: true })));
    const r = await buildBlock(input());
    if (!r.ok) throw new Error(r.error);
    expect(r.spec.statuses).toEqual([{ key: "novyy", label: "Новый" }, { key: "done", label: "Готов" }]);
    expect(r.spec.status_public).toBe(true);
    structured.mockResolvedValueOnce(reply(llmSpec({ statuses: [{ key: "one", label: "Один" }], status_public: true })));
    const r2 = await buildBlock(input());
    if (!r2.ok) throw new Error(r2.error);
    expect(r2.spec.statuses).toBeUndefined();
    expect(r2.spec.status_public).toBeUndefined();
  });
});
