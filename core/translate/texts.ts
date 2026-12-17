// Какие тексты переводятся: общий список «путь -> текст» для страницы, записи, подписей блока и данных сайта.
// Путь - адрес текста внутри объекта (sections.2.items.0.title): по нему перевод кладётся на место оригинала.
// Модуль без сервера: им пользуются и сайт, и админка.
import { sectionDef, type Section } from "../sections";
import type { BlockSpec } from "../declarative/spec";

export type TrKind = "page" | "record" | "block" | "site" | "product";

export interface TrText {
  path: string;
  /** Подпись в окне перевода частями: ["2", "Баннер", "Заголовок"] - админка переводит каждую часть */
  label: string[];
  value: string;
  /** Длинный текст - большое поле */
  long?: boolean;
}

/** Перевод одного текста: t - перевод, src - оригинал, с которого переводили. */
export interface TrEntry {
  t: string;
  src: string;
}
export type TrData = Record<string, TrEntry>;

const SEC_KEYS: [keyof Section, string, boolean][] = [
  ["kicker", "Надпись над заголовком", false],
  ["title", "Заголовок", false],
  ["text", "Текст", true],
  ["button_label", "Кнопка", false],
  ["button2_label", "Вторая кнопка", false],
];

const has = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

export function pageTexts(p: { title?: string; body?: string; sections?: Section[] }): TrText[] {
  const out: TrText[] = [];
  if (has(p.title)) out.push({ path: "title", label: ["Заголовок страницы"], value: p.title });
  if (has(p.body)) out.push({ path: "body", label: ["Текст"], value: p.body, long: true });
  (p.sections ?? []).forEach((s, i) => {
    const def = sectionDef(s.type);
    const name = def?.label ?? s.type;
    for (const [k, label, long] of SEC_KEYS) {
      const v = s[k];
      if (has(v)) out.push({ path: `sections.${i}.${k}`, label: [String(i + 1), name, label], value: v, long });
    }
    // Подпись пункта (цена тарифа, автор отзыва, вид контакта) - не переводится: это цифры, имена, служебные значения.
    (s.items ?? []).forEach((it, j) => {
      const item = def?.item;
      if (has(it.title)) out.push({ path: `sections.${i}.items.${j}.title`, label: [String(i + 1), name, `${item?.name ?? "Пункт"} ${j + 1}`, item?.titleName ?? "Заголовок"], value: it.title });
      if (has(it.text)) out.push({ path: `sections.${i}.items.${j}.text`, label: [String(i + 1), name, `${item?.name ?? "Пункт"} ${j + 1}`, item?.textName ?? "Текст"], value: it.text, long: true });
    });
  });
  return out;
}

/** Переводятся текстовые поля, которые видны на сайте; цены, даты, телефоны, картинки - общие. */
export function recordTexts(spec: BlockSpec, data: Record<string, unknown>): TrText[] {
  return spec.fields
    .filter((f) => ["text", "textarea", "richtext"].includes(f.type) && f.public !== false && has(data[f.key]))
    .map((f) => ({ path: f.key, label: [f.label], value: data[f.key] as string, long: f.type !== "text" }));
}

/** Товар каталога: название, описание, характеристики (название и значение). Цена, артикул, вес - общие. */
export function productTexts(p: { name?: string | null; description?: string | null; attributes?: { key: string; value: string }[] | null }): TrText[] {
  const out: TrText[] = [];
  if (has(p.name)) out.push({ path: "name", label: ["Название"], value: p.name });
  if (has(p.description)) out.push({ path: "description", label: ["Описание"], value: p.description, long: true });
  (p.attributes ?? []).forEach((a, i) => {
    if (has(a?.key)) out.push({ path: `attributes.${i}.key`, label: ["Характеристика", String(i + 1)], value: a.key });
    if (has(a?.value)) out.push({ path: `attributes.${i}.value`, label: ["Характеристика", a.key || String(i + 1), "Значение"], value: a.value });
  });
  return out;
}

/** Подписи блока на сайте: заголовок раздела, пункт меню, форма, названия полей, варианты выбора, статусы. */
export function blockTexts(spec: BlockSpec): TrText[] {
  const out: TrText[] = [];
  const add = (path: string, label: string[], v: unknown, long = false) => has(v) && out.push({ path, label, value: v, long });
  if (spec.site) {
    add("site.title", ["Раздел на сайте", "Заголовок"], spec.site.title);
    add("site.menu", ["Раздел на сайте", "Пункт меню"], spec.site.menu);
    add("site.intro", ["Раздел на сайте", "Вступление"], spec.site.intro, true);
  }
  if (spec.form) {
    add("form.title", ["Форма", "Заголовок"], spec.form.title);
    add("form.menu", ["Форма", "Пункт меню"], spec.form.menu);
    add("form.button", ["Форма", "Кнопка"], spec.form.button);
    add("form.success", ["Форма", "Текст после отправки"], spec.form.success, true);
    add("form.consent", ["Форма", "Согласие"], spec.form.consent, true);
  }
  const onSite = new Set([...(spec.site ? spec.fields.filter((f) => f.public !== false).map((f) => f.key) : []), ...(spec.form?.fields ?? [])]);
  spec.fields.forEach((f, i) => {
    if (!onSite.has(f.key)) return;
    add(`fields.${i}.label`, ["Поле", f.label], f.label);
    if (spec.form?.fields.includes(f.key)) add(`fields.${i}.hint`, ["Поле", f.label, "Подсказка"], f.hint);
    // Варианты выбора: в записи хранится оригинал, переводится только то, что видит посетитель.
    (f.options ?? []).forEach((o, j) => add(`fields.${i}.options.${j}`, ["Поле", f.label, "Вариант"], o));
  });
  if (spec.status_public) spec.statuses?.forEach((st, i) => add(`statuses.${i}.label`, ["Статус"], st.label));
  spec.totals?.forEach((t, i) => t.public && add(`totals.${i}.label`, ["Итог"], t.label));
  return out;
}

export interface SiteTextSource {
  project_name?: string;
  tagline?: string;
  address?: string;
  hours?: string;
  announcement?: string;
  footer?: string;
}

export function siteTexts(s: SiteTextSource): TrText[] {
  const L: [keyof SiteTextSource, string, boolean][] = [
    ["project_name", "Название сайта", false],
    ["tagline", "Короткое описание", false],
    ["announcement", "Объявление над шапкой", false],
    ["footer", "Текст в подвале", true],
    ["address", "Адрес", false],
    ["hours", "Часы работы", false],
  ];
  return L.filter(([k]) => has(s[k])).map(([k, label, long]) => ({ path: k, label: [label], value: s[k]!, long }));
}

// --- пути ---

const parts = (path: string) => path.split(".");

export function getAt(o: unknown, path: string): unknown {
  return parts(path).reduce<unknown>((x, k) => (x && typeof x === "object" ? (x as Record<string, unknown>)[k] : undefined), o);
}

/** Положить значение по пути (объект уже скопирован). Пути нет - ничего не делает. */
function setAt(o: unknown, path: string, v: string): void {
  const p = parts(path);
  let x = o as Record<string, unknown>;
  for (const k of p.slice(0, -1)) {
    if (!x || typeof x[k] !== "object" || x[k] === null) return;
    x = x[k] as Record<string, unknown>;
  }
  if (x && typeof x[p[p.length - 1]] === "string") x[p[p.length - 1]] = v;
}

/** Копия объекта с переводом на месте оригинала. Устаревший перевод тоже показывается: лучше, чем текст на другом языке. */
export function applyTexts<T>(obj: T, texts: TrText[], tr: TrData | null | undefined, skip?: (path: string) => boolean): T {
  if (!tr || !Object.keys(tr).length) return obj;
  const copy = structuredClone(obj);
  for (const x of texts) {
    const e = tr[x.path];
    if (e?.t && !skip?.(x.path)) setAt(copy, x.path, e.t);
  }
  return copy;
}

/** Сколько переведено, сколько устарело (оригинал поменялся после перевода). */
export function trStatus(texts: TrText[], tr: TrData | null | undefined) {
  let done = 0;
  let outdated = 0;
  for (const x of texts) {
    const e = tr?.[x.path];
    if (!e?.t) continue;
    done++;
    if (e.src !== x.value) outdated++;
  }
  return { total: texts.length, done, outdated };
}
