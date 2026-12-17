import type { BlockServer } from "@/core/registry/types";
import { getBlock, setBlockConfig } from "@/core/registry";
import { publish } from "@/core/bus";
import { putPreview } from "@/core/preview";
import { getSettings } from "@/core/db/settings";
import { cleanContacts, contactDef, filledContacts, type ContactKind } from "@/core/site/contacts";
import { structured, type LlmImage } from "@/core/llm";
import { FONTS, THEMES, TOKEN_SPEC, cleanTokens, isColor, resolveTokens, themeById, tokensSchema, type ThemeTokens } from "../themes";

const BLOCK_ID = "theme";

export interface ThemeConfig {
  theme: string;
  /** правки поверх выбранного набора */
  tokens: Partial<ThemeTokens>;
  logo: string | null;
  footer: string;
  /** строка объявления над шапкой («Бесплатная доставка от 200 zł») */
  announcement: string;
  /** кнопка связи в шапке и круглая кнопка в углу; сами контакты - в «Настройках сайта» (settings.contacts) */
  contact_header: ContactKind | null;
  contact_float: ContactKind | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Настройки из базы; старый формат (theme + accent) понимается. */
export function readConfig(raw: unknown): ThemeConfig {
  const c = (raw ?? {}) as Record<string, unknown>;
  const tokens = cleanTokens(c.tokens);
  if (isColor(c.accent) && !tokens.accent) tokens.accent = c.accent;
  return {
    theme: themeById(c.theme).id,
    tokens,
    logo: typeof c.logo === "string" && UUID.test(c.logo) ? c.logo : null,
    footer: typeof c.footer === "string" ? c.footer.slice(0, 600) : "",
    announcement: typeof c.announcement === "string" ? c.announcement.slice(0, 160) : "",
    contact_header: contactDef(c.contact_header)?.chat ? (c.contact_header as ContactKind) : null,
    contact_float: contactDef(c.contact_float)?.chat ? (c.contact_float as ContactKind) : null,
  };
}

function normalize(raw: unknown): ThemeConfig | string {
  const b = (raw ?? {}) as Record<string, unknown>;
  if (!THEMES.some((t) => t.id === b.theme)) return "Выберите тему";
  if (b.logo !== null && b.logo !== undefined && !(typeof b.logo === "string" && UUID.test(b.logo))) return "Неверный логотип";
  if (String(b.footer ?? "").trim().length > 600) return "Подвал - до 600 символов";
  if (String(b.announcement ?? "").trim().length > 160) return "Объявление - до 160 символов";
  const c: ThemeConfig = readConfig({ ...b, footer: String(b.footer ?? "").trim(), announcement: String(b.announcement ?? "").trim() });
  // Правки, совпадающие с набором, не храним: при смене набора они не мешают.
  const base = themeById(c.theme).tokens;
  for (const k of Object.keys(c.tokens) as (keyof ThemeTokens)[]) if (c.tokens[k] === base[k]) delete c.tokens[k];
  return c;
}

const AI_SYSTEM = `Ты - помощник по оформлению сайта. Ты меняешь ТОЛЬКО настройки темы: цвета, шрифты, размеры, отступы, вид шапки и кнопок.
Содержимое страниц, тексты, разделы и код ты не меняешь и не обещаешь поменять.
Получаешь текущие значения настроек и просьбу владельца (иногда со скриншотом сайта, который ему понравился).
Верни:
- tokens: новые значения ТОЛЬКО тех настроек, которые нужно изменить; остальные - null.
- theme: id готового набора, если просят «другой стиль целиком» или скриншот явно ближе к другому набору; иначе null.
- reply: 1-3 коротких предложения по-русски, что ты поменял (без технических названий настроек).
Правила:
- цвета строго #rrggbb; текст должен хорошо читаться на фоне (контраст);
- «бирюзовый» ~ #14b8a6, «чуть больше» = на 1-2 шага шкалы, «намного» = на 3-4 шага;
- по скриншоту: подбери фон, текст, главный цвет, второй фон, шрифты похожего характера из списка, скругления, жирность и регистр заголовков, вид кнопок и шапки;
- если просьба не про оформление (добавить страницу, поменять текст) - tokens все null и в reply объясни, что это делается в разделе «Страницы».`;

function describe(t: ThemeTokens): string {
  return Object.entries(TOKEN_SPEC)
    .map(([k, s]) => {
      const v = t[k as keyof ThemeTokens];
      const extra =
        s.kind === "enum" ? ` (варианты: ${s.options.map((o) => `${o.v}=${o.label}`).join(", ")})` : s.kind === "range" ? ` (${s.min}-${s.max}${s.unit}, шаг ${s.step})` : "";
      return `${k} = ${JSON.stringify(v)} - ${s.label}${extra}`;
    })
    .join("\n");
}

const server: BlockServer = {
  actions: {
    /** Наборы для выбора (инсталлятор, админка). */
    async themes() {
      return THEMES.map(({ id, title, description, tokens: t }) => ({
        id,
        title,
        description,
        tokens: t,
        swatch: { bg: t.bg, surface: t.alt, text: t.text, accent: t.accent },
      }));
    },
    async fonts() {
      return FONTS.map(({ id, title, css, kind }) => ({ id, title, css, kind }));
    },
    async get() {
      const [b, settings] = await Promise.all([getBlock(BLOCK_ID), getSettings()]);
      // contact_options - какие телефон и мессенджеры заполнены в «Настройках сайта» (для кнопок связи).
      const filled = filledContacts(cleanContacts(settings.contacts).contacts).filter((f) => f.def.chat);
      return { ...readConfig(b?.config), contact_options: filled.map((f) => f.def.kind) };
    },
    async save(body: unknown) {
      const c = normalize(body);
      if (typeof c === "string") throw new Error(c);
      const { remember, whoNow } = await import("@/core/revisions");
      await remember("theme", BLOCK_ID, readConfig((await getBlock(BLOCK_ID))?.config), await whoNow(), readConfig({ ...c }));
      await setBlockConfig(BLOCK_ID, { ...c });
      await publish("theme.updated", { theme: c.theme });
      return { ok: true };
    },
    /** Черновик для живого предпросмотра: сайт по /?theme_draft=<код> рисуется с этими настройками. */
    async preview(body: unknown) {
      const b = (body ?? {}) as { config?: unknown; token?: string };
      const c = normalize(b.config);
      if (typeof c === "string") throw new Error(c);
      return { token: putPreview("theme", c, b.token) };
    },
    /**
     * ИИ-помощник оформления: «сделай отступы больше и цвет бирюзовый», «сделай как на скриншоте».
     * Модель видит только настройки темы и отдаёт новые значения; проверяет их код (cleanTokens).
     * Ничего не сохраняется: значения попадают в форму, человек смотрит предпросмотр и жмёт «Сохранить».
     */
    async ai(body: unknown) {
      const b = (body ?? {}) as { message?: unknown; image?: unknown; config?: unknown; history?: unknown };
      const message = String(b.message ?? "").trim().slice(0, 2000);
      if (!message && !b.image) throw new Error("Напишите, что поменять, или приложите скриншот");
      const cur = readConfig(b.config);
      const t = resolveTokens(cur.theme, cur.tokens);
      let images: LlmImage[] | undefined;
      if (typeof b.image === "string") {
        const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(b.image);
        if (!m) throw new Error("Картинка: JPG, PNG или WEBP");
        if (m[2].length > 6_000_000) throw new Error("Картинка слишком большая");
        images = [{ media_type: m[1] as LlmImage["media_type"], data: m[2] }];
      }
      const history = (Array.isArray(b.history) ? b.history : [])
        .slice(-6)
        .filter((x): x is { role: "user" | "assistant"; content: string } => !!x && (x.role === "user" || x.role === "assistant") && typeof x.content === "string")
        .map((x) => ({ role: x.role, content: x.content.slice(0, 1000) }));
      const schema = {
        type: "object",
        additionalProperties: false,
        required: ["reply", "theme", "tokens"],
        properties: {
          reply: { type: "string" },
          theme: { type: ["string", "null"], enum: [...THEMES.map((x) => x.id), null] },
          tokens: tokensSchema(),
        },
      };
      const sets = THEMES.map((x) => `${x.id} - ${x.title}: ${x.description}`).join("\n");
      const fonts = FONTS.map((f) => `${f.id} - ${f.title} (${f.kind})`).join("\n");
      const r = await structured<{ reply: string; theme: string | null; tokens: Record<string, unknown> }>({
        system: AI_SYSTEM,
        messages: [
          ...history,
          {
            role: "user",
            content: `Готовые наборы:\n${sets}\n\nШрифты:\n${fonts}\n\nТекущий набор: ${cur.theme}\nТекущие настройки:\n${describe(t)}\n\nПросьба: ${message || "сделай оформление как на скриншоте"}${images ? "\n(скриншот приложен)" : ""}`,
          },
        ],
        schema,
        images,
        block: BLOCK_ID,
        operation: images ? "theme_ai_image" : "theme_ai",
      });
      if (!r.ok) {
        throw new Error(
          r.reason === "disabled"
            ? "ИИ не подключён: настройте его в разделе «ИИ» или меняйте оформление вручную"
            : r.reason === "quota"
              ? r.error
              : images
                ? "ИИ не смог разобрать картинку. Возможно, выбранная модель не умеет смотреть изображения - попробуйте описать словами"
                : "ИИ не смог ответить, попробуйте ещё раз"
        );
      }
      const theme = r.data.theme && THEMES.some((x) => x.id === r.data.theme) ? r.data.theme : cur.theme;
      const fromSet = theme !== cur.theme ? {} : cur.tokens;
      const changes = cleanTokens(Object.fromEntries(Object.entries(r.data.tokens ?? {}).filter(([, v]) => v !== null)));
      const config: ThemeConfig = { ...cur, theme, tokens: { ...fromSet, ...changes } };
      return { reply: r.data.reply.slice(0, 600), config, changed: Object.keys(changes).length + (theme !== cur.theme ? 1 : 0) };
    },
  },
};
export default server;
