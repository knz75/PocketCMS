import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Section } from "@/core/sections";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

// ИИ подменён: тест проверяет, что код делает с ответом модели, а не саму модель.
const llm: { data: unknown; ok: boolean; last?: { system: string; messages: { content: string }[] } } = { data: null, ok: true };
vi.mock("@/core/llm", () => ({
  llmEnabled: async () => true,
  structured: async (o: { system: string; messages: { content: string }[] }) => {
    llm.last = o;
    return llm.ok ? { ok: true, data: llm.data, attempts: 1 } : { ok: false, reason: "disabled", error: "off", attempts: 0 };
  },
}));
const { pageAi } = await import("@/core/sections/ai");
const { batchParse, batchSave } = await import("@/blocks/products/server/batch");
const { defaultCurrency } = await import("@/blocks/products/server/currency");

const IMG = "11111111-1111-4111-8111-111111111111";
const SND = "22222222-2222-4222-8222-222222222222";
const ALIEN = "99999999-9999-4999-8999-999999999999";
const nul = { variant: null, scheme: null, kicker: null, title: null, text: null, image_id: null, audio_id: null, block: null, limit: null, button_label: null, button_href: null, button2_label: null, button2_href: null, items: [] };

describe("ИИ страницы", () => {
  const page: Section[] = [
    { type: "hero", title: "Старый заголовок", image_id: IMG },
    { type: "audio", title: "Позвоните", audio_id: SND, button_label: "Звонок" },
  ];
  const base = { title: "О нас", sections: page, language: "en", blocks: [{ id: "flights", title: "Полёты", form: true }], pages: [{ href: "/about", title: "About" }] };

  it("секции из ответа проходят проверку; чужие картинки и звук выбрасываются", async () => {
    llm.data = {
      reply: "Done",
      title: null,
      sections: [
        { ...nul, type: "hero", variant: "center", title: "New title", image_id: IMG.toUpperCase() },
        { ...nul, type: "split", title: "Story", text: "Text", image_id: ALIEN },
        { ...nul, type: "audio", title: "Call", audio_id: SND, button_label: "Call" },
        { ...nul, type: "audio", title: "Invented sound", audio_id: ALIEN },
        { ...nul, type: "faq", title: "FAQ", scheme: "alt", items: [{ title: "Q?", text: "A.", label: null, href: null, image_id: ALIEN }] },
        { ...nul, type: "form", block: "flights", title: "Book" },
      ],
    };
    const r = await pageAi({ ...base, message: "make it better" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.errors).toEqual([]);
    expect(r.sections).toEqual([
      { type: "hero", variant: "center", title: "New title", image_id: IMG },
      { type: "split", title: "Story", text: "Text" },
      { type: "audio", title: "Call", audio_id: SND, button_label: "Call" },
      { type: "faq", scheme: "alt", title: "FAQ", items: [{ title: "Q?", text: "A." }] },
      { type: "form", block: "flights", title: "Book" },
    ]);
    // модель видит текущие секции, разделы, страницы и язык сайта
    expect(llm.last!.messages.at(-1)!.content).toContain("Старый заголовок");
    expect(llm.last!.messages.at(-1)!.content).toContain("/about");
    expect(llm.last!.system).toContain('"en"');
  });

  it("плохая ссылка и чужой раздел - ошибки для человека; без ИИ - отказ", async () => {
    llm.data = {
      reply: "ok",
      title: "Delivery",
      sections: [
        { ...nul, type: "button", title: "Go", button_label: "Go", button_href: "javascript:alert(1)" },
        { ...nul, type: "records", block: "ghosts" },
      ],
    };
    const r = await pageAi({ ...base, message: "x" });
    expect(r.ok && r.title).toBe("Delivery");
    expect(r.ok && r.errors.map((e) => e.message)).toEqual([
      "Секция 1 «Призыв с кнопкой»: у кнопки нужны надпись и куда она ведёт",
      "Секция 2 «Записи раздела»: выберите раздел",
    ]);
    llm.ok = false;
    expect((await pageAi({ ...base, message: "x" })).ok).toBe(false);
    llm.ok = true;
  });
});

describe("несколько товаров сразу", () => {
  useTestDb();
  let cur = "";
  beforeEach(async () => {
    cur = await defaultCurrency();
  });
  const p = (o: Record<string, unknown>) => ({ product_id: null, name: null, price: null, currency: "XXX", description: null, sku: null, weight_kg: null, attributes: [], category_id: null, ...o });

  it("ИИ раскладывает список, код ставит валюту и не даёт чужой id; сохраняются только верные", async () => {
    const [{ id: cat }] = await sql()`insert into categories (name) values ('Bikes') returning id`;
    llm.data = {
      reply: "Found 3",
      products: [
        p({ product_id: "33333333-3333-4333-8333-333333333333", name: "Lunar Cruiser", price: 1200, category_id: cat, attributes: [{ key: "Gravity", value: "1/6 g" }, { key: " ", value: "" }] }),
        p({ name: "Bell", price: 49, category_id: 9999 }),
        p({ name: "No price" }),
      ],
    };
    const r = await batchParse({ text: "Lunar Cruiser 1200\nBell 49\nNo price" });
    expect(r.reply).toBe("Found 3");
    expect(r.items.map((x) => [x.draft.name, x.draft.product_id, x.draft.currency])).toEqual([
      ["Lunar Cruiser", null, cur],
      ["Bell", null, cur],
      ["No price", null, cur],
    ]);
    expect(r.items[0].draft.attributes).toEqual([{ key: "Gravity", value: "1/6 g" }]);
    expect(r.items[0].errors).toEqual([]);
    expect(r.items[1].errors).toEqual(["Такой категории нет"]);
    expect(r.items[2].errors).toEqual(["Цена должна быть больше 0"]);

    const s = await batchSave({ drafts: [r.items[0].draft, { ...r.items[1].draft, category_id: null }, r.items[2].draft] });
    expect(s.created).toBe(2);
    expect(s.failed).toEqual([{ index: 2, name: "No price", errors: ["Цена должна быть больше 0"] }]);
    const rows = await sql()`select name, price::float as price, category_id, status from products order by name`;
    expect(rows.map((x) => [x.name, x.price, x.category_id, x.status])).toEqual([
      ["Bell", 49, null, "published"],
      ["Lunar Cruiser", 1200, cat, "published"],
    ]);
  });

  it("пусто, слишком много, без ИИ - понятные отказы", async () => {
    await expect(batchParse({ text: "  " })).rejects.toThrow("Вставьте список товаров");
    await expect(batchSave({ drafts: [] })).rejects.toThrow("Нет товаров");
    await expect(batchSave({ drafts: Array(51).fill(p({ name: "x", price: 1 })) })).rejects.toThrow("Не больше 50");
    llm.ok = false;
    await expect(batchParse({ text: "a" })).rejects.toThrow("ИИ не подключён");
    llm.ok = true;
  });
});

describe("наблюдатель", () => {
  it("видит предпросмотр, но ИИ и сохранение ему закрыты", async () => {
    const { READ_ACTIONS } = await import("@/app/api/_lib");
    expect(READ_ACTIONS.has("preview")).toBe(true);
    for (const a of ["ai", "batch_parse", "batch_save", "delete", "set_status", "add_category"]) expect(READ_ACTIONS.has(a), a).toBe(false);
  });
});
