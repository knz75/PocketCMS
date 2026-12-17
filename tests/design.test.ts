import { describe, expect, it, vi } from "vitest";

// ИИ подменён: проверяем, что код делает с его ответом, а не сам ИИ.
const llm = vi.hoisted(() => ({ reply: null as unknown, calls: [] as unknown[] }));
vi.mock("@/core/llm", () => ({
  structured: async (o: unknown) => {
    llm.calls.push(o);
    return llm.reply;
  },
}));

import { SECTION_TYPES, cleanSections, gridCols, newSection } from "@/core/sections";
import { THEMES, cleanTokens, resolveTokens, themeVars, tokensSchema } from "@/blocks/theme/themes";
import themeServer, { readConfig } from "@/blocks/theme/server";
import { getPreview, putPreview } from "@/core/preview";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

const UUID = "0b9f1c2e-1111-4a2b-8c3d-1234567890ab";

describe("секции v1.4", () => {
  const ok = (raw: unknown[]) => cleanSections(raw, ["works"], ["works"]);

  it("заготовка каждого вида проходит проверку (записи и форма - с выбранным разделом, аудио - с загруженным звуком)", () => {
    for (const t of SECTION_TYPES) {
      const s = {
        ...newSection(t.type),
        ...(t.type === "records" || t.type === "form" ? { block: "works" } : {}),
        ...(t.type === "audio" ? { audio_id: "00000000-0000-4000-8000-000000000000" } : {}),
      };
      expect(ok([s]).errors, t.type).toEqual([]);
    }
  });

  it("вариант, схема и элементы чистятся; неизвестное отбрасывается", () => {
    const r = ok([
      {
        type: "features",
        variant: "steps",
        scheme: "dark",
        evil: "<script>",
        items: [{ title: "Шаг", text: "Текст", hack: 1 }, {}, { title: "x".repeat(500) }],
      },
      { type: "features", variant: "nope", scheme: "default" },
    ]);
    expect(r.errors).toEqual([]);
    expect(r.sections[0]).toEqual({ type: "features", variant: "steps", scheme: "dark", items: [{ title: "Шаг", text: "Текст" }, { title: "x".repeat(150) }] });
    expect(r.sections[1]).toEqual({ type: "features" });
  });

  it("ссылки в элементах и кнопках проверяются", () => {
    const r = ok([
      { type: "pricing", items: [{ title: "A", href: "javascript:alert(1)" }] },
      { type: "hero", title: "Т", button2_label: "Ещё", button2_href: "/o-nas" },
      { type: "button", title: "Без кнопки" },
    ]);
    expect(r.errors.map((e) => e.message)).toEqual([
      "Секция 1 «Цены», тариф 1: неверная ссылка",
      "Секция 3 «Призыв с кнопкой»: нужна кнопка - надпись и куда ведёт",
    ]);
    expect(r.sections[1]).toEqual({ type: "hero", title: "Т", button2_label: "Ещё", button2_href: "/o-nas" });
  });

  it("картинки элементов - только id из медиатеки", () => {
    const r = ok([{ type: "gallery", items: [{ image_id: UUID.toUpperCase(), title: "Фото" }, { image_id: "../etc/passwd" }] }]);
    expect(r.sections[0].items).toEqual([{ image_id: UUID, title: "Фото" }]);
  });

  it("текст с одной картинкой допустим (бывшая картинка страницы)", () => {
    expect(ok([{ type: "text", image_id: UUID }]).errors).toEqual([]);
  });
});

describe("оформление: настройки темы", () => {
  it("cleanTokens принимает только допустимое и подравнивает числа к шкале", () => {
    expect(
      cleanTokens({ accent: "#14B8A6", bg: "red", head_font: "comic-sans", body_font: "lora", radius: 99, width: 1033, space: "huge", sticky: "yes", head_upper: true, x: 1 })
    ).toEqual({ accent: "#14b8a6", body_font: "lora", radius: 32, width: 1040, head_upper: true });
  });

  it("набор + правки; правки поверх любого набора", () => {
    const t = resolveTokens("warm", { accent: "#000000" });
    expect(t.head_font).toBe(THEMES.find((x) => x.id === "warm")!.tokens.head_font);
    expect(t.accent).toBe("#000000");
    expect(resolveTokens("nope", {}).bg).toBe(THEMES[0].tokens.bg);
  });

  it("текст на кнопке и тёмных секциях подбирается по контрасту", () => {
    expect(themeVars(resolveTokens("clean", {}))["--accent-text"]).toBe("#ffffff");
    expect(themeVars(resolveTokens("dark", {}))["--accent-text"]).toBe("#111111");
    expect(themeVars(resolveTokens("clean", {}))["--dark-text"]).not.toBe("#111111");
  });

  it("старые настройки (theme + accent) понимаются", () => {
    expect(readConfig({ theme: "dark", accent: "#123456", logo: null, footer: "Тел." })).toEqual({
      theme: "dark",
      tokens: { accent: "#123456" },
      logo: null,
      footer: "Тел.",
      announcement: "",
      contact_header: null,
      contact_float: null,
    });
  });

  it("схема для ИИ описывает все настройки", () => {
    const s = tokensSchema() as { properties: Record<string, unknown>; required: string[] };
    expect(s.required.sort()).toEqual(Object.keys(THEMES[0].tokens).sort());
  });

  it("черновик предпросмотра: тот же код обновляет черновик, чужой вид не читается", () => {
    const t = putPreview("theme", { a: 1 });
    expect(putPreview("theme", { a: 2 }, t)).toBe(t);
    expect(getPreview("theme", t)).toEqual({ a: 2 });
    expect(getPreview("page", t)).toBeNull();
    expect(getPreview("theme", "../../x")).toBeNull();
  });
});

describe("ИИ-помощник оформления", () => {
  const ai = themeServer.actions!.ai;
  const cur = { theme: "clean", tokens: { radius: 4 }, logo: null, footer: "", announcement: "" };

  it("меняет только настройки темы и только допустимыми значениями", async () => {
    llm.reply = { ok: true, attempts: 1, data: { reply: "Готово", theme: null, tokens: { accent: "#14b8a6", space: "airy", radius: null, bg: "not-a-color", width: 5000 } } };
    const r = (await ai({ message: "бирюзовый и больше воздуха", config: cur })) as { config: { tokens: Record<string, unknown>; theme: string }; changed: number };
    expect(r.config.theme).toBe("clean");
    expect(r.config.tokens).toEqual({ radius: 4, accent: "#14b8a6", space: "airy", width: 1440 });
    expect(r.changed).toBe(3);
  });

  it("смена набора сбрасывает старые правки; скриншот уходит в ИИ картинкой", async () => {
    llm.calls.length = 0;
    llm.reply = { ok: true, attempts: 1, data: { reply: "Как на скриншоте", theme: "luxe", tokens: { accent: "#c9a96a" } } };
    const png = "data:image/png;base64,iVBORw0KGgo=";
    const r = (await ai({ message: "", image: png, config: cur })) as { config: { tokens: Record<string, unknown>; theme: string } };
    expect(r.config).toMatchObject({ theme: "luxe", tokens: { accent: "#c9a96a" } });
    expect((llm.calls[0] as { images: unknown[] }).images).toEqual([{ media_type: "image/png", data: "iVBORw0KGgo=" }]);
  });

  it("не картинка - отказ без вызова ИИ; ИИ выключен - понятная ошибка", async () => {
    llm.calls.length = 0;
    await expect(ai({ message: "x", image: "data:text/html;base64,PGh0bWw+", config: cur })).rejects.toThrow("JPG, PNG или WEBP");
    expect(llm.calls).toHaveLength(0);
    llm.reply = { ok: false, reason: "disabled", error: "ИИ не подключён", attempts: 0 };
    await expect(ai({ message: "x", config: cur })).rejects.toThrow("ИИ не подключён");
  });
});

describe("обновление базы: страницы из секций", () => {
  useTestDb();

  it("нетронутые стартовые Главная и Контакты стали страницами из секций", async () => {
    const rows = await sql()`select slug, body, sections from pages order by sort`;
    const home = rows.find((r) => r.slug === "home")!;
    expect(home.body).toBe("");
    expect((home.sections as { type: string }[]).map((s) => s.type)).toEqual(["hero", "features", "split", "faq", "contacts", "button"]);
    // v1.5: нейтральные примеры без «клиентов» и «цен», помечены как пример; заголовок - название сайта.
    const secs = home.sections as { sample?: boolean; title?: string }[];
    expect(secs.every((x) => x.sample)).toBe(true);
    expect(JSON.stringify(secs)).not.toMatch(/клиент|Три причины|гаранти/i);
    const [site] = await sql()`select value from settings where key = 'project_name'`;
    if (site) expect(secs[0].title).toBe(site.value);
    const contacts = rows.find((r) => r.slug === "contacts")!;
    expect((contacts.sections as { type: string }[])[0].type).toBe("contacts");
    // v1.5: строки-примеры (+00 000 000 000) убраны - контакты берутся из «Контактов сайта».
    expect((contacts.sections as { items?: unknown }[])[0].items).toBeUndefined();
    // Страница /contacts есть - кнопка «Связаться» по-прежнему ведёт на неё.
    expect(JSON.stringify(home.sections)).toContain('"button_href":"#contacts"');
    // Готовые секции проходят ту же проверку, что и сохранённые из редактора.
    expect(cleanSections(home.sections, [], []).errors).toEqual([]);
  });
});

describe("сетка карточек", () => {
  it("последний ряд как можно полнее", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => gridCols(n))).toEqual([1, 2, 3, 4, 3, 3, 4, 4, 3, 4]);
    expect(gridCols(5, 3)).toBe(3);
  });
});
