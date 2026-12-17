// Оформление сайта: готовые наборы (пресеты) и настройки поверх них.
// Как в редакторах тем Shopify/WordPress: тема = набор значений (цвета, шрифты, скругления, отступы),
// человек или ИИ меняет значения, а не код. Файл общий для сервера (рамка сайта) и админки.

export const FONTS = [
  { id: "inter", title: "Inter", css: `"Inter Variable", system-ui, sans-serif`, kind: "Без засечек" },
  { id: "manrope", title: "Manrope", css: `"Manrope Variable", system-ui, sans-serif`, kind: "Без засечек" },
  { id: "montserrat", title: "Montserrat", css: `"Montserrat Variable", system-ui, sans-serif`, kind: "Без засечек" },
  { id: "rubik", title: "Rubik", css: `"Rubik Variable", system-ui, sans-serif`, kind: "Округлый" },
  { id: "raleway", title: "Raleway", css: `"Raleway Variable", system-ui, sans-serif`, kind: "Изящный" },
  { id: "unbounded", title: "Unbounded", css: `"Unbounded Variable", system-ui, sans-serif`, kind: "Широкий, современный" },
  { id: "oswald", title: "Oswald", css: `"Oswald Variable", "Arial Narrow", sans-serif`, kind: "Узкий, плакатный" },
  { id: "playfair", title: "Playfair Display", css: `"Playfair Display Variable", Georgia, serif`, kind: "С засечками, контрастный" },
  { id: "lora", title: "Lora", css: `"Lora Variable", Georgia, serif`, kind: "С засечками, мягкий" },
  { id: "cormorant", title: "Cormorant Garamond", css: `"Cormorant Garamond Variable", Georgia, serif`, kind: "С засечками, элегантный" },
  { id: "system", title: "Системный", css: `system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`, kind: "Как в системе" },
] as const;
export type FontId = (typeof FONTS)[number]["id"];
export const fontCss = (id: unknown) => (FONTS.find((f) => f.id === id) ?? FONTS[0]).css;

/** Все настройки оформления. У каждой - понятный смысл для человека и для ИИ-помощника. */
export interface ThemeTokens {
  /** фон сайта */
  bg: string;
  /** цвет текста */
  text: string;
  /** главный цвет: кнопки, ссылки, цены */
  accent: string;
  /** фон «второго цвета» для чередования секций */
  alt: string;
  /** фон тёмных секций и подвала */
  dark: string;
  head_font: FontId;
  body_font: FontId;
  /** жирность заголовков 300-900 */
  head_weight: number;
  /** заголовки заглавными */
  head_upper: boolean;
  /** размер заголовков, 80-130 (%) */
  head_scale: number;
  /** скругление углов, px */
  radius: number;
  /** вид кнопок */
  button: "solid" | "outline" | "pill";
  /** ширина содержимого, px */
  width: number;
  /** воздух между секциями */
  space: "compact" | "normal" | "airy";
  /** шапка: логотип слева, по центру или минимальная */
  header: "left" | "center" | "minimal";
  /** фон шапки */
  header_bg: "bg" | "dark" | "accent" | "transparent";
  /** шапка прилипает к верху при прокрутке */
  sticky: boolean;
  /** подвал тёмный */
  footer_dark: boolean;
}

export interface ThemeDef {
  id: string;
  title: string;
  description: string;
  tokens: ThemeTokens;
}

export const THEMES: ThemeDef[] = [
  {
    id: "clean",
    title: "Строгая",
    description: "Светлая и деловая: компания, услуги, визитка.",
    tokens: {
      bg: "#ffffff", text: "#161b26", accent: "#2f5bea", alt: "#f3f5f9", dark: "#0f172a",
      head_font: "inter", body_font: "inter", head_weight: 700, head_upper: false, head_scale: 100,
      radius: 10, button: "solid", width: 1200, space: "normal", header: "left", header_bg: "bg", sticky: true, footer_dark: true,
    },
  },
  {
    id: "warm",
    title: "Тёплая",
    description: "Уютная, с красивыми заголовками: магазин, кафе, мастерская.",
    tokens: {
      bg: "#faf5ee", text: "#3b2a20", accent: "#c2562d", alt: "#f1e6d6", dark: "#2b1d15",
      head_font: "playfair", body_font: "manrope", head_weight: 600, head_upper: false, head_scale: 105,
      radius: 18, button: "pill", width: 1140, space: "airy", header: "center", header_bg: "bg", sticky: false, footer_dark: true,
    },
  },
  {
    id: "dark",
    title: "Тёмная",
    description: "Контрастная и современная: студия, IT, техника, портфолио.",
    tokens: {
      bg: "#0b0d12", text: "#eceef3", accent: "#3fe0c5", alt: "#141821", dark: "#050608",
      head_font: "unbounded", body_font: "manrope", head_weight: 600, head_upper: false, head_scale: 95,
      radius: 16, button: "solid", width: 1240, space: "airy", header: "left", header_bg: "transparent", sticky: true, footer_dark: true,
    },
  },
  {
    id: "minimal",
    title: "Минимал",
    description: "Чёрное на белом, крупный шрифт и много воздуха: дизайн, мода, архитектура.",
    tokens: {
      bg: "#ffffff", text: "#0a0a0a", accent: "#0a0a0a", alt: "#f2f1ee", dark: "#0a0a0a",
      head_font: "montserrat", body_font: "inter", head_weight: 800, head_upper: false, head_scale: 115,
      radius: 0, button: "outline", width: 1280, space: "airy", header: "minimal", header_bg: "bg", sticky: false, footer_dark: false,
    },
  },
  {
    id: "bright",
    title: "Яркая",
    description: "Сочные цвета и мягкие формы: курсы, приложения, детские товары, фитнес.",
    tokens: {
      bg: "#fbfaff", text: "#1d1442", accent: "#7c3aed", alt: "#f0ebff", dark: "#1d1442",
      head_font: "rubik", body_font: "rubik", head_weight: 700, head_upper: false, head_scale: 105,
      radius: 22, button: "pill", width: 1200, space: "normal", header: "left", header_bg: "bg", sticky: true, footer_dark: true,
    },
  },
  {
    id: "nature",
    title: "Природа",
    description: "Спокойные зелёные тона: эко-товары, сад, косметика, здоровье.",
    tokens: {
      bg: "#f6f4ee", text: "#1f2a1f", accent: "#3f6b45", alt: "#e8ede1", dark: "#1c261d",
      head_font: "lora", body_font: "manrope", head_weight: 600, head_upper: false, head_scale: 100,
      radius: 8, button: "solid", width: 1140, space: "airy", header: "center", header_bg: "bg", sticky: false, footer_dark: true,
    },
  },
  {
    id: "luxe",
    title: "Элегантная",
    description: "Тёмный фон и золото: ресторан, вино, ювелирка, салон.",
    tokens: {
      bg: "#0f0e0c", text: "#efe8dc", accent: "#c9a96a", alt: "#1a1814", dark: "#070706",
      head_font: "cormorant", body_font: "raleway", head_weight: 500, head_upper: true, head_scale: 110,
      radius: 0, button: "outline", width: 1180, space: "airy", header: "center", header_bg: "transparent", sticky: false, footer_dark: true,
    },
  },
];

export const themeById = (id: unknown) => THEMES.find((t) => t.id === id) ?? THEMES[0];
export const isColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

/** Описание настроек: проверка значений, подписи в админке и JSON-схема для ИИ - из одного места. */
type Spec =
  | { kind: "color"; label: string }
  | { kind: "font"; label: string }
  | { kind: "range"; label: string; min: number; max: number; step: number; unit: string }
  | { kind: "bool"; label: string }
  | { kind: "enum"; label: string; options: { v: string; label: string }[] };

export const TOKEN_SPEC: Record<keyof ThemeTokens, Spec> = {
  bg: { kind: "color", label: "Фон" },
  text: { kind: "color", label: "Текст" },
  accent: { kind: "color", label: "Главный цвет (кнопки, ссылки, цены)" },
  alt: { kind: "color", label: "Второй фон (чередование секций)" },
  dark: { kind: "color", label: "Тёмный фон (секции, подвал)" },
  head_font: { kind: "font", label: "Шрифт заголовков" },
  body_font: { kind: "font", label: "Шрифт текста" },
  head_weight: { kind: "range", label: "Жирность заголовков", min: 300, max: 900, step: 100, unit: "" },
  head_upper: { kind: "bool", label: "Заголовки заглавными буквами" },
  head_scale: { kind: "range", label: "Размер заголовков", min: 80, max: 130, step: 5, unit: "%" },
  radius: { kind: "range", label: "Скругление углов", min: 0, max: 32, step: 2, unit: "px" },
  button: {
    kind: "enum",
    label: "Кнопки",
    options: [
      { v: "solid", label: "Залитые" },
      { v: "outline", label: "Контурные" },
      { v: "pill", label: "Капсулы" },
    ],
  },
  width: { kind: "range", label: "Ширина содержимого", min: 960, max: 1440, step: 20, unit: "px" },
  space: {
    kind: "enum",
    label: "Отступы между секциями",
    options: [
      { v: "compact", label: "Плотно" },
      { v: "normal", label: "Обычно" },
      { v: "airy", label: "Много воздуха" },
    ],
  },
  header: {
    kind: "enum",
    label: "Шапка",
    options: [
      { v: "left", label: "Логотип слева" },
      { v: "center", label: "Логотип по центру" },
      { v: "minimal", label: "Минимальная" },
    ],
  },
  header_bg: {
    kind: "enum",
    label: "Фон шапки",
    options: [
      { v: "bg", label: "Как сайт" },
      { v: "transparent", label: "Прозрачная" },
      { v: "dark", label: "Тёмная" },
      { v: "accent", label: "Главный цвет" },
    ],
  },
  sticky: { kind: "bool", label: "Шапка прилипает при прокрутке" },
  footer_dark: { kind: "bool", label: "Тёмный подвал" },
};

/** Оставить только допустимые значения; неверное - пропускается. */
export function cleanTokens(raw: unknown): Partial<ThemeTokens> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, s] of Object.entries(TOKEN_SPEC)) {
    const v = b[k];
    if (v === undefined || v === null) continue;
    if (s.kind === "color" && isColor(v)) out[k] = v.toLowerCase();
    else if (s.kind === "font" && FONTS.some((f) => f.id === v)) out[k] = v;
    else if (s.kind === "bool" && typeof v === "boolean") out[k] = v;
    else if (s.kind === "enum" && s.options.some((o) => o.v === v)) out[k] = v;
    else if (s.kind === "range" && typeof v === "number" && Number.isFinite(v)) {
      out[k] = Math.max(s.min, Math.min(s.max, Math.round(v / s.step) * s.step));
    }
  }
  return out as Partial<ThemeTokens>;
}

/** JSON-схема настроек для ИИ: все поля необязательны, ИИ меняет только то, о чём просили. */
export function tokensSchema(): object {
  const props: Record<string, object> = {};
  for (const [k, s] of Object.entries(TOKEN_SPEC)) {
    const d = { description: s.label };
    if (s.kind === "color") props[k] = { type: ["string", "null"], ...d, description: s.label + ", #rrggbb" };
    else if (s.kind === "font") props[k] = { type: ["string", "null"], enum: [...FONTS.map((f) => f.id), null], ...d };
    else if (s.kind === "bool") props[k] = { type: ["boolean", "null"], ...d };
    else if (s.kind === "enum") props[k] = { type: ["string", "null"], enum: [...s.options.map((o) => o.v), null], ...d };
    else props[k] = { type: ["number", "null"], ...d, description: `${s.label}, ${s.min}-${s.max}${s.unit}` };
  }
  return { type: "object", additionalProperties: false, required: Object.keys(props), properties: props };
}

/** Итоговые значения: пресет + правки владельца. */
export function resolveTokens(themeId: unknown, overrides: unknown): ThemeTokens {
  return { ...themeById(themeId).tokens, ...cleanTokens(overrides) };
}

/** Тёмный ли цвет (для подбора текста поверх него). */
export function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 < 0.6;
}
const on = (hex: string, light = "#ffffff", dark = "#111111") => (isDark(hex) ? light : dark);

const SPACE = { compact: "56px", normal: "88px", airy: "128px" } as const;

/** CSS-переменные темы для корня сайта. */
export function themeVars(t: ThemeTokens): Record<string, string> {
  const headerBg = t.header_bg === "dark" ? t.dark : t.header_bg === "accent" ? t.accent : t.bg;
  return {
    "--bg": t.bg,
    "--text": t.text,
    "--accent": t.accent,
    "--accent-text": on(t.accent),
    "--alt": t.alt,
    "--alt-text": on(t.alt, "#f4f4f4", t.text),
    "--dark": t.dark,
    "--dark-text": on(t.dark, "#f3f1ec", "#111111"),
    // Акцент поверх тёмного фона: если он сам тёмный - светлая кнопка.
    "--dark-accent": isDark(t.accent) && isDark(t.dark) ? "#ffffff" : t.accent,
    "--font": fontCss(t.body_font),
    "--head-font": fontCss(t.head_font),
    "--head-weight": String(t.head_weight),
    "--head-transform": t.head_upper ? "uppercase" : "none",
    "--head-spacing": t.head_upper ? "0.06em" : t.head_weight >= 700 ? "-0.02em" : "-0.005em",
    "--h-scale": String(t.head_scale / 100),
    "--radius": `${t.radius}px`,
    "--btn-radius": t.button === "pill" ? "999px" : `${Math.min(t.radius, 14)}px`,
    "--max": `${t.width}px`,
    "--sec": SPACE[t.space],
    "--head-bg": t.header_bg === "transparent" ? "transparent" : headerBg,
    "--head-text": t.header_bg === "transparent" ? t.text : on(headerBg, "#f5f5f5", t.text),
    "--foot-bg": t.footer_dark ? t.dark : t.alt,
    "--foot-text": t.footer_dark ? on(t.dark, "#f3f1ec", "#111111") : t.text,
  };
}

/** Классы рамки сайта по настройкам (вид шапки, кнопок). */
export function themeClasses(t: ThemeTokens): string {
  return [`th`, `hd-${t.header}`, t.sticky ? "hd-sticky" : "", t.header_bg === "transparent" ? "hd-clear" : "", `btn-${t.button}`].filter(Boolean).join(" ");
}

/**
 * Общие стили рамки и классов site-*, которыми блоки размечают содержимое.
 * Всё внутри .th, админку не задевает. Цвета берутся из «схемы» секции (--s-*):
 * обычная, второй фон, главный цвет, тёмная - как color schemes в темах Shopify.
 */
export const BASE_CSS = `
.th { --s-bg: var(--bg); --s-text: var(--text); --s-btn: var(--accent); --s-btn-text: var(--accent-text); --s-link: var(--accent);
  min-height: 100vh; display: flex; flex-direction: column; background: var(--bg); color: var(--text); font-family: var(--font);
  font-size: 17px; line-height: 1.65; overflow-x: clip; -webkit-font-smoothing: antialiased; }
.th, .th .sc { --s-muted: color-mix(in srgb, var(--s-text) 64%, var(--s-bg)); --s-line: color-mix(in srgb, var(--s-text) 13%, var(--s-bg));
  --s-card: color-mix(in srgb, var(--s-text) 4%, var(--s-bg)); }
.th *, .th *::before, .th *::after { box-sizing: border-box; }
.th a { color: inherit; }
.th img { max-width: 100%; }
.th .sc-alt { --s-bg: var(--alt); --s-text: var(--alt-text); }
.th .sc-accent { --s-bg: var(--accent); --s-text: var(--accent-text); --s-btn: var(--accent-text); --s-btn-text: var(--accent); --s-link: var(--accent-text); }
.th .sc-dark { --s-bg: var(--dark); --s-text: var(--dark-text); --s-btn: var(--dark-accent); --s-btn-text: var(--dark); --s-link: var(--dark-accent); }
.th .sc { background: var(--s-bg); color: var(--s-text); }
.th-wrap, .site-in { width: 100%; max-width: var(--max); margin: 0 auto; padding: 0 clamp(18px, 4vw, 40px); }

/* ---- шапка ---- */
.th-ann { background: var(--accent); color: var(--accent-text); text-align: center; font-size: 14px; padding: 8px 16px; font-weight: 500; }
.th-head { background: var(--head-bg); color: var(--head-text); position: relative; z-index: 20; }
.th.hd-sticky .th-head { position: sticky; top: 0; }
.th.hd-sticky:not(.hd-clear) .th-head { box-shadow: 0 1px 0 color-mix(in srgb, var(--head-text) 10%, transparent); }
/* Прозрачная шапка ложится поверх первого баннера страницы; на остальных страницах она просто цвета фона. */
.th.hd-clear .th-head { background: var(--bg); }
.th.hd-clear:has(.sec-first-hero) .th-head { position: absolute; left: 0; right: 0; background: transparent; }
.th.hd-clear:not(.hd-sticky):has(.sec-first-hero.on-img) .th-head { color: #fff; }
.th.hd-clear.hd-sticky .th-head { position: sticky; background: color-mix(in srgb, var(--bg) 78%, transparent); backdrop-filter: blur(14px); }
.th.hd-clear.hd-sticky:has(.sec-first-hero) .th-head { position: sticky; margin-bottom: -84px; }
.th.hd-clear:has(.sec-first-hero) .sec-first-hero { padding-top: calc(var(--sec) + 84px); }
.th-head-in { display: flex; align-items: center; gap: 28px; min-height: 84px; }
.th-brand { display: flex; align-items: center; gap: 12px; font-family: var(--head-font); font-weight: var(--head-weight); text-transform: var(--head-transform);
  letter-spacing: var(--head-spacing); font-size: 22px; text-decoration: none; line-height: 1.1; }
.th-brand img { height: 44px; width: auto; display: block; }
.th-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 30px; margin-left: auto; }
.th-nav a { text-decoration: none; font-size: 15px; font-weight: 500; opacity: .82; transition: opacity .15s; position: relative; padding: 4px 0; }
.th-nav a:hover, .th-nav a.cur { opacity: 1; }
.th-nav a.cur::after { content: ""; position: absolute; left: 0; right: 0; bottom: -2px; height: 2px; background: currentColor; border-radius: 2px; }
.th.hd-center .th-head-in { flex-direction: column; gap: 14px; padding-top: 26px; padding-bottom: 18px; }
.th.hd-center .th-brand { font-size: 30px; }
.th.hd-center .th-nav { margin: 0; justify-content: center; }
.th.hd-minimal .th-head-in { min-height: 72px; }
.th.hd-minimal .th-nav a { font-size: 13px; text-transform: uppercase; letter-spacing: .12em; }
.th-burger, .th-burger-in { display: none; }
@media (max-width: 820px) {
  .th-head-in, .th.hd-center .th-head-in { flex-direction: row; min-height: 66px; padding-top: 0; padding-bottom: 0; gap: 12px; }
  .th.hd-center .th-brand, .th-brand { font-size: 20px; }
  .th-burger { display: flex; margin-left: auto; width: 42px; height: 42px; align-items: center; justify-content: center; cursor: pointer; border-radius: 10px; }
  .th-burger span, .th-burger span::before, .th-burger span::after { content: ""; display: block; width: 22px; height: 2px; background: currentColor; position: relative; border-radius: 2px; }
  .th-burger span::before { position: absolute; top: -7px; } .th-burger span::after { position: absolute; top: 7px; }
  .th-nav { display: none; position: absolute; left: 0; right: 0; top: 100%; flex-direction: column; align-items: stretch; gap: 0; padding: 8px 20px 18px;
    background: var(--bg); color: var(--text); box-shadow: 0 18px 30px rgba(0,0,0,.12); }
  .th-nav a { padding: 12px 0; font-size: 17px; border-bottom: 1px solid color-mix(in srgb, var(--text) 10%, transparent); }
  .th-nav a.cur::after { display: none; }
  .th-burger-in:checked ~ .th-nav { display: flex; }
}

/* ---- содержимое ---- */
.th-main { flex: 1; }
.th-main > .th-wrap { padding-top: 48px; padding-bottom: 72px; }
.th-main > .th-wrap:has(> .site-page) { padding-top: 0; padding-bottom: 0; max-width: none; padding-left: 0; padding-right: 0; }
.th h1, .th h2, .th h3, .th h4 { font-family: var(--head-font); font-weight: var(--head-weight); text-transform: var(--head-transform);
  letter-spacing: var(--head-spacing); line-height: 1.12; margin: 0 0 .5em; text-wrap: balance; }
.site-h1 { font-size: calc(clamp(32px, 4.2vw, 52px) * var(--h-scale)); }
.site-h2 { font-size: calc(clamp(28px, 3.4vw, 44px) * var(--h-scale)); }
.site-muted { color: var(--s-muted); }
.site-prose { max-width: 720px; }
.site-prose.wide { max-width: none; }
.site-prose p, .site-prose ul, .site-prose ol { margin: 0 0 1em; }
.site-prose h2 { font-size: calc(26px * var(--h-scale)); margin-top: 1.4em; }
.site-prose img { max-width: 100%; border-radius: var(--radius); }
.site-prose a { color: var(--s-link); }
.site-hero { width: 100%; max-height: 520px; object-fit: cover; border-radius: var(--radius); margin: 0 0 32px; display: block; }

/* кнопки */
.site-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; background: var(--s-btn); color: var(--s-btn-text) !important; border: 2px solid var(--s-btn);
  border-radius: var(--btn-radius); padding: 14px 30px; font: inherit; font-size: 16px; font-weight: 600; line-height: 1.2; text-decoration: none; cursor: pointer;
  transition: transform .15s, filter .15s, background .15s, color .15s; }
.site-btn:hover { transform: translateY(-1px); filter: brightness(1.08); }
.site-btn.ghost, .th.btn-outline .site-btn { background: transparent; color: var(--s-btn) !important; }
.th.btn-outline .site-btn:hover, .site-btn.ghost:hover { background: var(--s-btn); color: var(--s-btn-text) !important; filter: none; }
.th.btn-outline .site-btn { text-transform: uppercase; letter-spacing: .1em; font-size: 14px; }
.site-btn.lg { padding: 17px 36px; font-size: 17px; }
.site-btns { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }

/* карточки */
.site-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 28px; }
.site-card { background: var(--s-card); border-radius: var(--radius); overflow: hidden; display: flex; flex-direction: column; text-decoration: none; color: inherit;
  transition: transform .2s, box-shadow .2s; }
a.site-card:hover { transform: translateY(-4px); box-shadow: 0 18px 40px -18px rgba(0,0,0,.28); }
.site-card-img { width: 100%; aspect-ratio: 4 / 5; object-fit: cover; background: var(--s-line); display: block; transition: transform .5s; }
a.site-card:hover .site-card-img { transform: scale(1.03); }
.site-card-noimg { width: 100%; aspect-ratio: 4 / 3; background: linear-gradient(135deg, var(--s-line), var(--s-card)); }
.site-card-body { padding: 18px 20px 22px; display: flex; flex-direction: column; gap: 6px; }
.site-card-body h3 { font-size: 19px; margin: 0; }
.site-list { display: grid; gap: 18px; }
.site-list .site-card { flex-direction: row; }
.site-list .site-card-img, .site-list .site-card-noimg { width: 240px; flex: none; aspect-ratio: 4 / 3; }
@media (max-width: 640px) { .site-list .site-card { flex-direction: column; } .site-list .site-card-img, .site-list .site-card-noimg { width: 100%; } }
.site-price { font-size: 20px; font-weight: 700; color: var(--s-link); }

/* формы */
.site-form { max-width: 620px; margin: 0; padding: clamp(22px, 3vw, 36px); background: var(--s-card); border-radius: var(--radius); display: flex; flex-direction: column; gap: 16px; }
.site-form h2 { font-size: calc(26px * var(--h-scale)); margin: 0; }
.site-field { display: flex; flex-direction: column; gap: 6px; }
.site-file { display: flex; flex-direction: column; gap: 4px; }
.site-field .site-file input { padding: 10px; background: var(--s-bg); }
.site-file-link { display: inline-flex; gap: 6px; align-items: center; color: var(--s-link); text-decoration: none; font-weight: 500; overflow-wrap: anywhere; }
.site-file-link:hover { text-decoration: underline; }
.site-field span { font-size: 14px; color: var(--s-muted); font-weight: 500; }
.site-field input, .site-field textarea, .site-field select { font: inherit; padding: 13px 15px; border: 1px solid var(--s-line); border-radius: min(var(--radius), 12px);
  background: var(--s-bg); color: var(--s-text); outline: none; transition: border-color .15s, box-shadow .15s; }
.site-field input:focus, .site-field textarea:focus, .site-field select:focus { border-color: var(--s-link); box-shadow: 0 0 0 3px color-mix(in srgb, var(--s-link) 22%, transparent); }
.site-field small { color: var(--s-muted); font-size: 13px; }
.site-field em, .site-check em, .site-form-err { color: #e5484d; font-style: normal; font-size: 13px; }
.site-field.has-err input, .site-field.has-err textarea, .site-field.has-err select { border-color: #e5484d; }
.site-check { display: flex; gap: 8px; align-items: flex-start; font-size: 14px; flex-wrap: wrap; }
.site-hp { position: absolute; left: -9999px; width: 1px; height: 1px; opacity: 0; }
.site-form .site-btn { align-self: flex-start; }

/* старые классы (баннер, призыв) - для страниц других блоков */
.site-section { margin: 0 0 56px; }
.site-section > h2 { font-size: calc(30px * var(--h-scale)); }
.site-banner { padding: 64px 44px; border-radius: var(--radius); background: var(--alt); background-size: cover; background-position: center; position: relative; overflow: hidden; }
.site-banner.has-img { color: #fff; }
.site-banner.has-img::before { content: ""; position: absolute; inset: 0; background: rgba(0,0,0,.45); }
.site-banner > * { position: relative; }
.site-cta { padding: 40px; border-radius: var(--radius); background: var(--alt); text-align: center; }
.site-back { display: inline-block; margin-bottom: 18px; color: var(--s-muted) !important; text-decoration: none; }
.site-product { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 56px; align-items: start; }
.site-product img { width: 100%; border-radius: var(--radius); display: block; }
.site-specs { display: grid; grid-template-columns: max-content 1fr; gap: 8px 18px; margin: 20px 0 0; }
.site-specs dt { color: var(--s-muted); }
.site-specs dd { margin: 0; }
@media (max-width: 760px) { .site-product { grid-template-columns: 1fr; gap: 24px; } .th-main > .th-wrap { padding-top: 28px; padding-bottom: 48px; } }

/* ---- подвал ---- */
.th-foot { background: var(--foot-bg); color: var(--foot-text); padding: 64px 0 36px; font-size: 15px; }
.th-foot-top { display: flex; flex-wrap: wrap; gap: 28px 56px; justify-content: space-between; padding-bottom: 36px;
  border-bottom: 1px solid color-mix(in srgb, var(--foot-text) 14%, transparent); }
.th-foot .th-brand { font-size: 24px; }
.th-foot-text { max-width: 420px; opacity: .75; margin: 12px 0 0; white-space: pre-line; }
.th-foot nav { display: grid; grid-auto-flow: column; grid-template-rows: repeat(4, auto); gap: 10px 48px; }
.th-foot nav a { text-decoration: none; opacity: .75; } .th-foot nav a:hover { opacity: 1; }
.th-foot-copy { padding-top: 24px; opacity: .55; font-size: 14px; }
@media (max-width: 640px) { .th-foot nav { grid-auto-flow: row; } }

/* ---- контакты сайта: кнопка в шапке, подвал, кнопка в углу, мессенджеры ---- */
.th-cta { display: inline-flex; align-items: center; gap: 8px; padding: 10px 18px; border-radius: var(--btn-radius); background: var(--accent); color: var(--accent-text, #fff) !important;
  text-decoration: none; font-weight: 600; font-size: 15px; white-space: nowrap; }
.th-cta svg { width: 18px; height: 18px; fill: currentColor; flex: none; }
.th-nav + .th-cta, .th-brand + .th-cta, .th-langs + .th-cta { margin-left: 8px; }
/* Переключатель языков: коды рядом с меню, текущий выделен */
.th-langs { display: flex; align-items: center; gap: 2px; margin-left: 18px; }
.th-brand + .th-langs { margin-left: auto; }
.th-langs a { font-size: 13px; font-weight: 600; letter-spacing: .04em; text-decoration: none; opacity: .6; padding: 5px 7px; border-radius: 7px; transition: opacity .15s, background .15s; }
.th-langs a:hover { opacity: 1; }
.th-langs a.cur { opacity: 1; background: color-mix(in srgb, currentColor 10%, transparent); }
.th.hd-center .th-langs { margin: 0; }
.th-brand + .th-cta { margin-left: auto; }
.th.hd-center .th-cta { margin: 0; }
.th-foot-contacts { display: flex; flex-direction: column; gap: 10px; min-width: 200px; }
.th-foot-contacts a, .th-foot-contacts span { display: inline-flex; align-items: center; gap: 10px; text-decoration: none; opacity: .85; }
.th-foot-contacts a:hover { opacity: 1; }
.th-foot-contacts svg { width: 18px; height: 18px; fill: currentColor; opacity: .8; flex: none; }
.socials { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
.socials a { width: 40px; height: 40px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
  border: 1px solid color-mix(in srgb, currentColor 22%, transparent); color: inherit; transition: background .15s, border-color .15s; }
.socials a:hover { background: color-mix(in srgb, currentColor 10%, transparent); border-color: currentColor; }
.socials svg { width: 18px; height: 18px; fill: currentColor; }
.th-float { position: fixed; right: 22px; bottom: 22px; z-index: 50; width: 60px; height: 60px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
  color: #fff; box-shadow: 0 10px 28px rgba(0,0,0,.28); transition: transform .15s; }
.th-float:hover { transform: scale(1.07); }
.th-float svg { width: 30px; height: 30px; fill: #fff; }
.chat-btns { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 22px; }
.chat-btn { display: inline-flex; align-items: center; gap: 8px; padding: 11px 18px; border-radius: 999px; background: var(--c); color: #fff !important;
  text-decoration: none; font-weight: 600; font-size: 15px; transition: filter .15s, transform .15s; }
.chat-btn:hover { filter: brightness(1.08); transform: translateY(-1px); }
.chat-btn svg { width: 18px; height: 18px; fill: #fff; }
.contacts-box { min-width: 0; }
.site-btn-broken { opacity: .55; outline: 2px dashed #ef4444; outline-offset: 3px; flex-direction: column; gap: 2px; }
.site-btn-broken small { font-size: 11px; font-weight: 500; color: #ef4444; text-transform: none; letter-spacing: 0; background: #fff; padding: 1px 6px; border-radius: 4px; }
@media (max-width: 820px) {
  .th-cta span { display: none; }
  .th-cta, .th-nav + .th-cta { padding: 10px; margin-left: auto; order: 2; }
  .th-head-in:has(.th-cta) .th-burger { margin-left: 4px; order: 3; }
  .th-langs, .th.hd-center .th-langs { margin-left: auto; order: 1; }
  .th-head-in:has(.th-langs) .th-cta { margin-left: 4px; }
  .th-head-in:has(.th-langs) .th-burger { margin-left: 4px; order: 3; }
  .th-langs a { padding: 5px; }
  .th-float { width: 54px; height: 54px; right: 16px; bottom: 16px; }
}

/* ---- секции страниц: полоса на всю ширину, внутри - ширина темы ---- */
.site-page { display: flex; flex-direction: column; }
.sec { padding: var(--sec) 0; position: relative; }
.sec + .sec.sc-default, .sec-title + .sec.sc-default { padding-top: calc(var(--sec) * .55); }
.sec.sc-default + .sec.sc-default { padding-top: 0; }
.sec-title { padding: calc(var(--sec) * .7) 0 calc(var(--sec) * .35); }
.sec-title .site-h1 { margin: 0; }
.sec-empty { padding: 80px 0; text-align: center; color: var(--s-muted); border: 2px dashed var(--s-line); margin: 24px; border-radius: 12px; }
.center { text-align: center; }
.sec-head { max-width: 760px; margin-bottom: clamp(28px, 4vw, 52px); }
.sec-head.center { margin-left: auto; margin-right: auto; text-align: center; }
.sec-head:last-child { margin-bottom: 0; }
.sec-kicker { font-size: 13px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--s-link); margin-bottom: 14px; }
.sc-accent .sec-kicker { color: inherit; opacity: .8; }
.site-h2 { margin-bottom: .45em; }
.sec-lead { font-size: clamp(17px, 1.5vw, 20px); color: var(--s-muted); line-height: 1.6; white-space: pre-line; }
.sec-head .sec-lead { margin: 0; }
.sec-h1 { font-size: calc(clamp(40px, 6.2vw, 84px) * var(--h-scale)); line-height: 1.02; margin-bottom: .35em; }
.sec-img { width: 100%; height: 100%; min-height: 320px; max-height: 620px; object-fit: cover; border-radius: var(--radius); display: block; }
.sec-noimg { background: linear-gradient(135deg, var(--s-line), var(--s-card)); border-radius: var(--radius); min-height: 320px; }
.sec-2col { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(32px, 6vw, 88px); align-items: center; }
.sec-2col.rev > :first-child { order: 2; }
.sec-2col .site-prose { max-width: none; }
.sec-2col .site-btns { margin-top: 26px; }
.sec-side { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: clamp(32px, 6vw, 96px); align-items: start; }
.sec-side .sec-head { margin-bottom: 0; }

/* баннер */
.sec-hero { padding: calc(var(--sec) * 1.15) 0; }
.sec-hero .hero-txt .site-btns { margin-top: 34px; }
.sec-hero .hero-txt .sec-lead { max-width: 620px; margin: 0; }
.sec-hero .hero-txt.center { max-width: 980px; margin: 0 auto; text-align: center; }
.sec-hero .hero-txt.center .sec-head, .sec-hero .hero-txt.center .sec-lead { margin-left: auto; margin-right: auto; max-width: 760px; }
.sec-hero .hero-txt.center .site-btns { justify-content: center; }
.sec-hero .sec-head { max-width: none; margin-bottom: 0; }
.sec-hero.v-overlay { background-size: cover; background-position: center; color: #fff; min-height: min(88vh, 820px); display: flex; align-items: center; }
.sec-hero.v-overlay .hero-txt { max-width: 720px; }
.sec-hero.v-overlay .sec-lead { color: rgba(255,255,255,.86); }
.sec-hero.v-overlay .sec-kicker { color: #fff; opacity: .85; }
.sec-hero.v-overlay .site-btn.ghost { color: #fff !important; border-color: #fff; }
.sec-hero.v-overlay > .site-in { width: 100%; }
.sec-hero .hero-img { min-height: 440px; max-height: 680px; aspect-ratio: 4 / 5; }
.sec-hero.v-center { text-align: center; }

/* колонки */
.sec-cols { display: grid; gap: clamp(20px, 2.6vw, 32px); grid-template-columns: repeat(3, 1fr); }
.sec-cols.n1 { grid-template-columns: minmax(0, 560px); justify-content: center; }
.sec-cols.n2 { grid-template-columns: repeat(2, 1fr); }
.sec-cols.n4 { grid-template-columns: repeat(4, 1fr); }
.feat h3 { font-size: calc(21px * var(--h-scale)); margin: 0 0 8px; }
.feat p { margin: 0; color: var(--s-muted); white-space: pre-line; }
.feat-img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: calc(var(--radius) * .8); margin-bottom: 20px; display: block; }
.v-cards .feat { background: var(--s-card); border-radius: var(--radius); padding: clamp(24px, 2.6vw, 36px); border: 1px solid var(--s-line); }
.v-steps .feat { border-top: 2px solid var(--s-text); padding-top: 22px; }
.feat-n { font-family: var(--head-font); font-size: 15px; font-weight: 700; color: var(--s-link); margin-bottom: 18px; letter-spacing: .06em; }

/* галерея */
.gal { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
.gal figure { margin: 0; position: relative; overflow: hidden; border-radius: var(--radius); }
.gal img { width: 100%; height: 100%; aspect-ratio: 1; object-fit: cover; display: block; transition: transform .6s; }
.gal figure:hover img { transform: scale(1.04); }
.gal figcaption { position: absolute; left: 0; right: 0; bottom: 0; padding: 28px 16px 12px; color: #fff; font-size: 14px; background: linear-gradient(transparent, rgba(0,0,0,.6)); }
.v-mosaic .gal { grid-auto-rows: 240px; }
.v-mosaic .gal img { aspect-ratio: auto; }
.v-mosaic .gal figure:nth-child(6n+1) { grid-column: span 2; grid-row: span 2; }
.v-mosaic .gal figure:nth-child(6n+5) { grid-row: span 2; }

/* отзывы */
.quote { margin: 0; background: var(--s-card); border: 1px solid var(--s-line); border-radius: var(--radius); padding: clamp(24px, 2.6vw, 36px); display: flex; flex-direction: column; gap: 22px; }
.quote blockquote { margin: 0; font-size: 18px; line-height: 1.55; flex: 1; }
.quote blockquote::before { content: "“"; display: block; font-family: var(--head-font); font-size: 56px; line-height: .6; color: var(--s-link); margin-bottom: 12px; }
.quote figcaption { display: flex; align-items: center; gap: 12px; }
.quote figcaption img { width: 46px; height: 46px; border-radius: 50%; object-fit: cover; }
.quote figcaption span { display: flex; flex-direction: column; line-height: 1.3; }
.quote small { color: var(--s-muted); }
.quotes-big { display: grid; gap: 56px; max-width: 900px; margin: 0 auto; text-align: center; }
.quotes-big .quote { background: none; border: 0; padding: 0; align-items: center; }
.quotes-big blockquote { font-family: var(--head-font); font-size: calc(clamp(24px, 2.8vw, 36px) * var(--h-scale)); line-height: 1.3; }

/* вопросы */
.faq { display: flex; flex-direction: column; border-top: 1px solid var(--s-line); }
.sec-faq.v-list .faq { max-width: 820px; margin: 0 auto; }
.faq details { border-bottom: 1px solid var(--s-line); }
.faq summary { cursor: pointer; list-style: none; padding: 22px 44px 22px 0; font-weight: 600; font-size: 18px; position: relative; }
.faq summary::-webkit-details-marker { display: none; }
.faq summary::after { content: "+"; position: absolute; right: 4px; top: 50%; transform: translateY(-50%); font-size: 26px; font-weight: 300; transition: transform .2s; }
.faq details[open] summary::after { transform: translateY(-50%) rotate(45deg); }
.faq details .site-prose { padding: 0 0 22px; color: var(--s-muted); max-width: none; }

/* цены */
.price { background: var(--s-card); border: 1px solid var(--s-line); border-radius: var(--radius); padding: clamp(26px, 2.8vw, 40px); display: flex; flex-direction: column; gap: 14px; }
.price h3 { font-size: 20px; margin: 0; }
.price-v { font-family: var(--head-font); font-size: calc(40px * var(--h-scale)); font-weight: var(--head-weight); line-height: 1.1; }
.price ul { list-style: none; padding: 0; margin: 6px 0 10px; display: flex; flex-direction: column; gap: 10px; flex: 1; }
.price li { padding-left: 28px; position: relative; color: var(--s-muted); }
.price li::before { content: "✓"; position: absolute; left: 0; color: var(--s-link); font-weight: 700; }
.price .site-btn { align-self: stretch; }
.price.hot { background: var(--s-btn); color: var(--s-btn-text); border-color: var(--s-btn); transform: translateY(-10px); box-shadow: 0 24px 50px -24px rgba(0,0,0,.4); }
.price.hot li, .price.hot li::before { color: inherit; }
.price.hot .site-btn { background: var(--s-btn-text); color: var(--s-btn) !important; border-color: var(--s-btn-text); }

/* цифры */
.stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px; text-align: center; }
.stats.n2 { grid-template-columns: repeat(2, 1fr); } .stats.n4 { grid-template-columns: repeat(4, 1fr); }
.stats b { display: block; font-family: var(--head-font); font-weight: var(--head-weight); font-size: calc(clamp(40px, 5vw, 68px) * var(--h-scale)); line-height: 1; margin-bottom: 10px; }
.stats span { color: var(--s-muted); }
.sc-accent .stats span, .sc-dark .stats span { color: inherit; opacity: .8; }

/* логотипы */
.logos { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 28px 64px; margin-top: 22px; }
.logos img { height: 40px; width: auto; filter: grayscale(1); opacity: .7; transition: .2s; }
.logos a:hover img, .logos span:hover img { filter: none; opacity: 1; }
.logo-txt { font-family: var(--head-font); font-size: 22px; font-weight: 700; opacity: .55; }

/* контакты */
.contacts { display: grid; gap: 18px; }
.contact { display: flex; flex-direction: column; gap: 2px; padding: 20px 22px; background: var(--s-card); border: 1px solid var(--s-line); border-radius: var(--radius); }
.contact small { color: var(--s-muted); font-size: 13px; text-transform: uppercase; letter-spacing: .08em; }
.contact a, .contact span { font-size: 19px; font-weight: 600; text-decoration: none; }
.contact a:hover { color: var(--s-link); }
.sec-contacts .site-btns { margin-top: 24px; justify-content: inherit; }
.sec-contacts .center .site-btns { justify-content: center; }

/* текст */
.sec-text .site-prose.center { margin: 0 auto; text-align: center; }
.sec-text .site-prose { margin: 0 auto; }
.sec-text .site-prose.lead { font-size: clamp(19px, 1.9vw, 24px); line-height: 1.55; max-width: 880px; }

/* призыв */
.cta-band { display: flex; align-items: center; justify-content: space-between; gap: 32px 56px; flex-wrap: wrap; }
.cta-band > div { max-width: 680px; }
.cta-band .site-h2 { margin-bottom: .25em; }
.cta-band .sec-lead { margin: 0; }
.sec-button.sc-default .cta-band { background: var(--s-card); border: 1px solid var(--s-line); border-radius: var(--radius); padding: clamp(28px, 4vw, 56px); }
.cta-plain { text-align: center; max-width: 760px; margin: 0 auto; }
.cta-plain .site-btns { justify-content: center; margin-top: 18px; }
.sec-button.v-plain { padding: calc(var(--sec) * .6) 0; }

/* аудио */
.audio-center { text-align: center; max-width: 760px; margin: 0 auto; }
.audio-center .site-btns { justify-content: center; }
.sec-audio .site-btns { margin-top: 22px; }
.audio-btn .audio-ico { display: inline-grid; place-items: center; width: 1.7em; height: 1.7em; border-radius: 50%; background: var(--s-btn-text); color: var(--s-btn); font-size: .75em; line-height: 1; }
.audio-btn.on { animation: audio-pulse 1.4s ease-in-out infinite; }
@keyframes audio-pulse { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--s-btn) 50%, transparent); } 60% { box-shadow: 0 0 0 16px transparent; } }
@media (prefers-reduced-motion: reduce) { .audio-btn.on { animation: none; } }
.audio-player { width: 100%; max-width: 560px; }
.audio-empty { width: 100%; max-width: 560px; height: 54px; }

/* форма */
.form-center { max-width: 640px; margin: 0 auto; }
.form-center .site-form { margin: 0 auto; }
.sec-form .site-form { max-width: none; }

@media (max-width: 900px) {
  .sec-2col, .sec-side { grid-template-columns: 1fr; }
  .sec-2col.rev > :first-child { order: 0; }
  .sec-cols, .sec-cols.n4 { grid-template-columns: repeat(2, 1fr); }
  .stats.n4 { grid-template-columns: repeat(2, 1fr); }
  .gal { grid-template-columns: repeat(2, 1fr); }
  .v-mosaic .gal { grid-auto-rows: 180px; }
  .price.hot { transform: none; }
  .sec-hero .hero-img { aspect-ratio: 4 / 3; min-height: 0; }
}
@media (max-width: 600px) {
  .sec-cols, .sec-cols.n2, .sec-cols.n4, .stats, .stats.n4 { grid-template-columns: 1fr; }
  .v-mosaic .gal figure:nth-child(6n+1) { grid-column: span 2; }
}
`;
