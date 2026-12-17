// Секции страницы: из чего собирается главная или любая страница сайта.
// Это данные (что показать), а не код: проверяет ядро, рисует тема через классы site-*/sec-*.
// Устроено как секции в темах Shopify: у каждого вида есть варианты раскладки, цветовая схема
// и готовая заготовка с примером текста, чтобы добавленная секция сразу выглядела законченной.
import type { FieldError } from "../registry/types";

export type SectionType =
  | "hero"
  | "split"
  | "features"
  | "gallery"
  | "testimonials"
  | "faq"
  | "pricing"
  | "stats"
  | "logos"
  | "contacts"
  | "text"
  | "button"
  | "records"
  | "form"
  | "audio";

export type Scheme = "default" | "alt" | "accent" | "dark";

/** Элемент секции: преимущество, фото, отзыв, вопрос, тариф, цифра, логотип, контакт. */
export interface SectionItem {
  title?: string;
  text?: string;
  image_id?: string | null;
  /** цена тарифа, цифра, подпись автора отзыва, вид контакта */
  label?: string;
  href?: string;
}

export interface Section {
  type: SectionType;
  /** маленькая надпись над заголовком */
  kicker?: string;
  title?: string;
  text?: string;
  image_id?: string | null;
  /** audio: id звука в media; надпись на кнопке - button_label */
  audio_id?: string | null;
  /** records / form: id загруженного блока */
  block?: string;
  /** records: сколько записей */
  limit?: number;
  button_label?: string;
  button_href?: string;
  button2_label?: string;
  button2_href?: string;
  /** вариант раскладки, свой у каждого вида */
  variant?: string;
  scheme?: Scheme;
  items?: SectionItem[];
  /** текст ещё из заготовки: редактор помечает секцию «пример», пока её не поменяли */
  sample?: boolean;
}

type F = "kicker" | "title" | "text" | "image" | "button" | "button2" | "block" | "form_block" | "limit" | "items" | "audio";
type ItemF = "title" | "text" | "image" | "label" | "href";

export interface SectionTypeDef {
  type: SectionType;
  label: string;
  hint: string;
  /** значок для каталога секций */
  icon: string;
  fields: F[];
  variants: { v: string; label: string }[];
  item?: { name: string; fields: ItemF[]; labelName?: string; titleName?: string; textName?: string; max: number };
  /** заготовка: с ней добавленная секция сразу выглядит готовой */
  preset: Omit<Section, "type">;
}

export const SECTION_TYPES: SectionTypeDef[] = [
  {
    type: "hero",
    label: "Баннер",
    hint: "Первый экран: крупный заголовок, текст, кнопки, фото",
    icon: "▣",
    fields: ["kicker", "title", "text", "image", "button", "button2"],
    variants: [
      { v: "overlay", label: "Фото на весь экран" },
      { v: "split", label: "Текст и фото рядом" },
      { v: "center", label: "Крупный текст по центру" },
    ],
    preset: {
      variant: "split",
      title: "Заголовок: о чём эта страница",
      text: "Одна-две фразы пояснения. Замените своим текстом.",
    },
  },
  {
    type: "split",
    label: "Картинка и текст",
    hint: "Фото с одной стороны, рассказ с другой",
    icon: "◧",
    fields: ["kicker", "title", "text", "image", "button"],
    variants: [
      { v: "image-left", label: "Фото слева" },
      { v: "image-right", label: "Фото справа" },
    ],
    preset: { variant: "image-left", title: "Заголовок рассказа", text: "Здесь рассказ, история или описание. Рядом - фото: загрузите его в настройках секции." },
  },
  {
    type: "features",
    label: "Преимущества",
    hint: "3-4 колонки с короткими пунктами или шагами",
    icon: "▦",
    fields: ["kicker", "title", "text", "items"],
    variants: [
      { v: "cards", label: "Карточки" },
      { v: "plain", label: "Без рамок" },
      { v: "steps", label: "Шаги 01, 02, 03" },
    ],
    item: { name: "Пункт", fields: ["image", "title", "text"], max: 12 },
    preset: {
      variant: "cards",
      title: "Главное коротко",
      items: [
        { title: "Первое", text: "Короткое пояснение в одно-два предложения." },
        { title: "Второе", text: "Короткое пояснение в одно-два предложения." },
        { title: "Третье", text: "Короткое пояснение в одно-два предложения." },
      ],
    },
  },
  {
    type: "gallery",
    label: "Галерея",
    hint: "Сетка фотографий с подписями",
    icon: "▤",
    fields: ["kicker", "title", "text", "items"],
    variants: [
      { v: "grid", label: "Ровная сетка" },
      { v: "mosaic", label: "Мозаика" },
    ],
    item: { name: "Фото", fields: ["image", "title"], titleName: "Подпись", max: 24 },
    preset: { variant: "mosaic", title: "Галерея", items: [] },
  },
  {
    type: "testimonials",
    label: "Отзывы",
    hint: "Отзывы, цитаты, мнения",
    icon: "❝",
    fields: ["kicker", "title", "items"],
    variants: [
      { v: "cards", label: "Карточки" },
      { v: "big", label: "Крупная цитата" },
    ],
    item: { name: "Отзыв", fields: ["text", "title", "label", "image"], textName: "Отзыв", titleName: "Имя", labelName: "Кто это (город, профессия)", max: 12 },
    preset: {
      variant: "cards",
      title: "Отзывы",
      items: [
        { text: "Текст отзыва или цитаты.", title: "Имя", label: "Подпись" },
        { text: "Текст отзыва или цитаты.", title: "Имя", label: "Подпись" },
        { text: "Текст отзыва или цитаты.", title: "Имя", label: "Подпись" },
      ],
    },
  },
  {
    type: "faq",
    label: "Вопросы и ответы",
    hint: "Частые вопросы раскрываются по клику",
    icon: "?",
    fields: ["kicker", "title", "text", "items"],
    variants: [
      { v: "list", label: "Список" },
      { v: "side", label: "Заголовок сбоку" },
    ],
    item: { name: "Вопрос", fields: ["title", "text"], titleName: "Вопрос", textName: "Ответ", max: 30 },
    preset: {
      variant: "side",
      title: "Вопросы и ответы",
      items: [
        { title: "Первый вопрос?", text: "Ответ на вопрос." },
        { title: "Второй вопрос?", text: "Ответ на вопрос." },
        { title: "Третий вопрос?", text: "Ответ на вопрос." },
      ],
    },
  },
  {
    type: "pricing",
    label: "Цены",
    hint: "Варианты с ценой и списком, что входит",
    icon: "₴",
    fields: ["kicker", "title", "text", "items"],
    variants: [{ v: "cards", label: "Карточки" }],
    item: { name: "Тариф", fields: ["title", "label", "text", "href"], labelName: "Цена", textName: "Что входит (каждый пункт с новой строки)", max: 6 },
    preset: {
      variant: "cards",
      title: "Цены",
      items: [
        { title: "Вариант 1", label: "100", text: "Что входит\nЕщё пункт" },
        { title: "Вариант 2", label: "200", text: "Что входит\nЕщё пункт" },
        { title: "Вариант 3", label: "300", text: "Что входит\nЕщё пункт" },
      ],
    },
  },
  {
    type: "stats",
    label: "Цифры",
    hint: "Крупные цифры с подписями",
    icon: "#",
    fields: ["kicker", "title", "items"],
    variants: [{ v: "row", label: "В ряд" }],
    item: { name: "Цифра", fields: ["label", "title"], labelName: "Цифра", titleName: "Подпись", max: 6 },
    preset: {
      variant: "row",
      items: [
        { label: "10", title: "подпись к цифре" },
        { label: "100", title: "подпись к цифре" },
        { label: "1000", title: "подпись к цифре" },
      ],
    },
  },
  {
    type: "logos",
    label: "Логотипы",
    hint: "Ряд логотипов: партнёры, бренды, упоминания",
    icon: "◎",
    fields: ["title", "items"],
    variants: [{ v: "row", label: "В ряд" }],
    item: { name: "Логотип", fields: ["image", "title", "href"], titleName: "Название", max: 16 },
    preset: { variant: "row", title: "Логотипы", items: [] },
  },
  {
    type: "contacts",
    label: "Контакты",
    hint: "Телефон, почта, адрес, часы работы",
    icon: "☎",
    fields: ["kicker", "title", "text", "items", "button"],
    variants: [
      { v: "split", label: "Две колонки" },
      { v: "cards", label: "Карточки" },
    ],
    item: { name: "Доп. строка", fields: ["label", "title", "href"], labelName: "Что это (например: Склад)", titleName: "Значение", max: 10 },
    // Телефон, мессенджеры, адрес и часы берутся из «Контактов сайта» (Оформление); здесь - только дополнительные строки.
    preset: { variant: "split", title: "Контакты", text: "Как с нами связаться." },
  },
  {
    type: "text",
    label: "Текст",
    hint: "Заголовок и текст с абзацами и списками",
    icon: "¶",
    fields: ["kicker", "title", "text", "image"],
    variants: [
      { v: "normal", label: "Обычный" },
      { v: "center", label: "По центру" },
      { v: "lead", label: "Крупный" },
    ],
    preset: { variant: "normal", title: "Заголовок", text: "Текст. Пустая строка - новый абзац.\n\n- пункт списка\n- ещё пункт" },
  },
  {
    type: "button",
    label: "Призыв с кнопкой",
    hint: "Яркая полоса или просто кнопка: «Записаться», «Позвонить»",
    icon: "➜",
    fields: ["title", "text", "button", "button2"],
    variants: [
      { v: "band", label: "Яркая полоса" },
      { v: "plain", label: "Только кнопка" },
    ],
    preset: { variant: "band", scheme: "accent", title: "Заголовок призыва", text: "Одна фраза: зачем нажимать кнопку.", button_label: "Связаться", button_href: "#contacts" },
  },
  {
    type: "records",
    label: "Записи раздела",
    hint: "Карточки записей из любого своего раздела",
    icon: "▥",
    fields: ["kicker", "title", "block", "limit"],
    variants: [{ v: "grid", label: "Сетка" }],
    preset: { variant: "grid", title: "", limit: 6 },
  },
  {
    type: "form",
    label: "Форма",
    hint: "Заявка, запись, вопрос - форму можно создать в один клик",
    icon: "✎",
    fields: ["kicker", "title", "text", "form_block"],
    variants: [
      { v: "split", label: "Текст и форма рядом" },
      { v: "center", label: "Форма по центру" },
    ],
    preset: { variant: "split", title: "Напишите нам", text: "Заполните форму - мы ответим." },
  },
  {
    type: "audio",
    label: "Аудио",
    hint: "Звук по кнопке: приветствие, подкаст, музыка, экскурсия",
    icon: "♪",
    fields: ["kicker", "title", "text", "image", "audio"],
    variants: [
      { v: "button", label: "Большая кнопка" },
      { v: "player", label: "Плеер" },
    ],
    preset: { variant: "button", title: "Послушайте", text: "Одна фраза о том, что в записи.", button_label: "Слушать" },
  },
];

export const SCHEMES: { v: Scheme; label: string }[] = [
  { v: "default", label: "Обычный фон" },
  { v: "alt", label: "Второй фон" },
  { v: "accent", label: "Главный цвет" },
  { v: "dark", label: "Тёмный" },
];

export const sectionDef = (t: unknown) => SECTION_TYPES.find((d) => d.type === t);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Куда ведёт кнопка: страница, секция этой страницы (#form), контакт сайта (contact:whatsapp) или своя ссылка. */
/** Сколько колонок у сетки карточек: последний ряд как можно полнее (6 - по 3, а не 4 + 2). */
export function gridCols(n: number, max = 4): number {
  if (n <= max) return Math.max(n, 1);
  if (max < 4) return max;
  if (n % 4 === 0) return 4;
  if (n % 3 === 0) return 3;
  return n % 4 >= n % 3 ? 4 : 3;
}

export const HREF = /^(\/[a-z0-9\-_/#?=&.]*|#[a-z]{2,20}|contact:[a-z]{1,20}|https?:\/\/[^\s<>"']+|tel:\+?[\d\s()-]+|mailto:[^\s@<>"']+@[^\s@<>"']+)$/i;
const MAX = 30;

/**
 * Проверить и очистить секции. blocks - какие блоки можно показывать (id загруженных блоков),
 * blocksWithForm - у каких есть форма. Лишние свойства отбрасываются, длины ограничены.
 */
export function cleanSections(raw: unknown, blocks: string[], blocksWithForm: string[]): { sections: Section[]; errors: FieldError[] } {
  const list = Array.isArray(raw) ? raw : [];
  const errors: FieldError[] = [];
  if (list.length > MAX) errors.push({ field: "sections", message: `Не больше ${MAX} секций` });
  const out: Section[] = [];
  list.slice(0, MAX).forEach((x, i) => {
    const s = (x ?? {}) as Record<string, unknown>;
    const def = sectionDef(s.type);
    const n = `Секция ${i + 1}${def ? ` «${def.label}»` : ""}`;
    if (!def) return errors.push({ field: "sections", message: `Секция ${i + 1}: неизвестный вид` });
    const type = def.type;
    const has = (f: F) => def.fields.includes(f);
    const str = (o: Record<string, unknown>, k: string, max: number) => (typeof o[k] === "string" ? (o[k] as string).trim().slice(0, max) : "");
    const sec: Section = { type };
    if (s.sample === true) sec.sample = true;
    if (typeof s.variant === "string" && def.variants.some((v) => v.v === s.variant)) sec.variant = s.variant;
    if (typeof s.scheme === "string" && s.scheme !== "default" && SCHEMES.some((c) => c.v === s.scheme)) sec.scheme = s.scheme as Scheme;
    const kicker = has("kicker") ? str(s, "kicker", 80) : "";
    const title = str(s, "title", 150);
    const text = has("text") || type === "text" ? str(s, "text", 20000) : "";
    if (kicker) sec.kicker = kicker;
    if (title) sec.title = title;
    if (text) sec.text = text;
    if (has("image") && typeof s.image_id === "string" && UUID.test(s.image_id)) sec.image_id = s.image_id.toLowerCase();
    const button = (k: "button" | "button2") => {
      const label = str(s, `${k}_label`, 40);
      const href = str(s, `${k}_href`, 500);
      if (!label && !href) return;
      if (!label || !HREF.test(href)) errors.push({ field: "sections", message: `${n}: у кнопки нужны надпись и куда она ведёт` });
      sec[`${k}_label`] = label;
      sec[`${k}_href`] = href;
    };
    if (has("button")) button("button");
    if (has("audio")) {
      if (typeof s.audio_id === "string" && UUID.test(s.audio_id)) sec.audio_id = s.audio_id.toLowerCase();
      else errors.push({ field: "sections", message: `${n}: загрузите звук` });
      const label = str(s, "button_label", 40);
      if (label) sec.button_label = label;
    }
    if (has("button2")) button("button2");
    if (type === "hero" && !title) errors.push({ field: "sections", message: `${n}: нужен заголовок` });
    if (type === "text" && !text && !sec.image_id) errors.push({ field: "sections", message: `${n}: пустой текст` });
    if (type === "button" && !sec.button_label) errors.push({ field: "sections", message: `${n}: нужна кнопка - надпись и куда ведёт` });
    if (has("block") || has("form_block")) {
      const b = str(s, "block", 40);
      if (!b || !(type === "form" ? blocksWithForm : blocks).includes(b))
        errors.push({ field: "sections", message: type === "form" ? `${n}: выберите раздел с формой для посетителей` : `${n}: выберите раздел` });
      sec.block = b;
      if (type === "records") sec.limit = Math.max(1, Math.min(24, Math.trunc(Number(s.limit) || 6)));
    }
    if (def.item) {
      const it = def.item;
      const items: SectionItem[] = [];
      (Array.isArray(s.items) ? s.items : []).slice(0, it.max).forEach((raw, j) => {
        const o = (raw ?? {}) as Record<string, unknown>;
        const item: SectionItem = {};
        if (it.fields.includes("title") && str(o, "title", 150)) item.title = str(o, "title", 150);
        if (it.fields.includes("text") && str(o, "text", 3000)) item.text = str(o, "text", 3000);
        if (it.fields.includes("label") && str(o, "label", 80)) item.label = str(o, "label", 80);
        if (it.fields.includes("image") && typeof o.image_id === "string" && UUID.test(o.image_id)) item.image_id = o.image_id.toLowerCase();
        if (it.fields.includes("href") && str(o, "href", 500)) {
          if (HREF.test(str(o, "href", 500))) item.href = str(o, "href", 500);
          else errors.push({ field: "sections", message: `${n}, ${it.name.toLowerCase()} ${j + 1}: неверная ссылка` });
        }
        if (Object.keys(item).length) items.push(item);
      });
      if (items.length) sec.items = items;
    }
    out.push(sec);
  });
  return { sections: out, errors };
}

/** Новая секция по заготовке. tr - перевод текстов-примеров на язык админки (редактор передаёт __). */
export function newSection(type: SectionType, tr?: (s: string) => string): Section {
  const def = sectionDef(type)!;
  const preset = structuredClone(def.preset);
  const t = (v: unknown): unknown => (typeof v === "string" && tr ? tr(v) : Array.isArray(v) ? v.map(t) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "variant" || k === "scheme" || k.endsWith("_href") ? x : t(x)])) : v);
  return { type, ...(t(preset) as typeof preset), sample: true };
}
