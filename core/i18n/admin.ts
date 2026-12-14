// Язык админки: русский или английский (как __() в WordPress: ключ - сама русская фраза).
// Нет перевода - показывается русский текст. Сообщения сервера («Не длиннее 200 символов»)
// переводятся по шаблонам: ключ «Не длиннее {n} символов» ловит любое число.
// Работает и в браузере, и при серверной отрисовке: язык ставит AdminLangProvider.
import { EN } from "./en";

export type AdminLang = "ru" | "en";
export const ADMIN_LANGS: { id: AdminLang; title: string }[] = [
  { id: "ru", title: "Русский" },
  { id: "en", title: "English" },
];
export const LANG_COOKIE = "cms_lang";

let current: AdminLang = "ru";
export const setAdminLang = (l: AdminLang) => void (current = l);
export const adminLang = () => current;

/** Язык по умолчанию - по браузеру: русский для ru/uk/be, иначе английский. */
export function langFrom(cookie: string | undefined | null, acceptLanguage?: string | null): AdminLang {
  if (cookie === "ru" || cookie === "en") return cookie;
  const first = (acceptLanguage ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
  if (!first) return "ru";
  return /^(ru|uk|be|kk)\b/.test(first) ? "ru" : "en";
}

let templates: { re: RegExp; names: string[]; en: string }[] | null = null;
function compiled() {
  if (templates) return templates;
  templates = [];
  for (const [ru, en] of Object.entries(EN)) {
    if (!/\{\w+\}/.test(ru)) continue;
    const names: string[] = [];
    const src = ru
      .split(/(\{\w+\})/)
      .map((p) => {
        const m = /^\{(\w+)\}$/.exec(p);
        if (m) return names.push(m[1]), "([\\s\\S]+?)";
        return p.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
      })
      .join("");
    templates.push({ re: new RegExp(`^${src}$`), names, en });
  }
  // длинные шаблоны первыми: «Не меньше {n}» не должен перехватить более точный
  templates.sort((a, b) => b.re.source.length - a.re.source.length);
  return templates;
}

const fill = (s: string, vars: Record<string, unknown>) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

function toEn(ru: string): string | null {
  const exact = EN[ru];
  if (exact !== undefined) return exact;
  for (const t of compiled()) {
    const m = t.re.exec(ru);
    if (m) return fill(t.en, Object.fromEntries(t.names.map((n, i) => [n, toEnPart(m[i + 1])])));
  }
  return null;
}
// Подставленный кусок тоже может быть фразой («Поле «Название»: Заполните поле»).
const toEnPart = (s: string) => toEn(s) ?? s;

/** Перевод фразы админки. vars - подстановки {0}, {n}, {name}. */
export function __(ru: string, vars?: Record<string, unknown>): string {
  let out = ru;
  if (current === "en" && ru) {
    const en = toEn(ru) ?? (ru.includes("; ") ? ru.split("; ").map((p) => toEn(p) ?? p).join("; ") : null);
    if (en !== null) out = en;
  }
  return vars ? fill(out, vars) : out;
}

/** Перевод на заданный язык, без глобального состояния (сервер: сообщения владельцу из фоновой обработки). */
export function trIn(lang: AdminLang, ru: string, vars?: Record<string, unknown>): string {
  let out = ru;
  if (lang === "en" && ru) out = toEn(ru) ?? ru;
  return vars ? fill(out, vars) : out;
}

/** Перевести поля ответа API: error, errors[].message, say (сообщения ядра на русском). */
export function translateBody(b: unknown): unknown {
  // Списки (массивы) и всё, что не объект, - как есть: переводятся только сообщения ядра.
  if (current !== "en" || !b || typeof b !== "object" || Array.isArray(b)) return b;
  const o = b as Record<string, unknown>;
  const out: Record<string, unknown> = { ...o };
  if (typeof o.error === "string") out.error = __(o.error);
  if (Array.isArray(o.errors)) out.errors = o.errors.map((e) => (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string" ? { ...e, message: __((e as { message: string }).message) } : e));
  if (typeof o.message === "string") out.message = __(o.message);
  return out;
}
