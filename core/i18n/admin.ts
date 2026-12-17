// Язык админки: русский, английский или польский (как __() в WordPress: ключ - сама русская фраза).
// Нет перевода - английский вариант (для польского), иначе русский текст. Сообщения сервера
// («Не длиннее 200 символов») переводятся по шаблонам: ключ «Не длиннее {n} символов» ловит любое число.
// Работает и в браузере, и при серверной отрисовке: язык ставит AdminLangProvider.
import { EN } from "./en";
import { PL } from "./pl";

export type AdminLang = "ru" | "en" | "pl";
export const ADMIN_LANGS: { id: AdminLang; title: string }[] = [
  { id: "ru", title: "Русский" },
  { id: "en", title: "English" },
  { id: "pl", title: "Polski" },
];
export const LANG_COOKIE = "cms_lang";
const DICTS: Record<Exclude<AdminLang, "ru">, Record<string, string>> = { en: EN, pl: PL };
const isLang = (x: unknown): x is AdminLang => ADMIN_LANGS.some((l) => l.id === x);

let current: AdminLang = "ru";
export const setAdminLang = (l: AdminLang) => void (current = l);
export const adminLang = () => current;

/**
 * Язык по умолчанию - по настройкам браузера (Accept-Language, по порядку предпочтения):
 * польский - pl; русский - ru, uk, be, kk; английский - en. Ни одного из них - английский.
 */
export function langFrom(cookie: string | undefined | null, acceptLanguage?: string | null): AdminLang {
  if (isLang(cookie)) return cookie;
  const list = (acceptLanguage ?? "")
    .split(",")
    .map((x, i) => {
      const [tag, ...params] = x.trim().toLowerCase().split(";");
      const q = Number(params.find((p) => p.trim().startsWith("q="))?.trim().slice(2) ?? 1);
      return { base: tag.split("-")[0], q: Number.isFinite(q) ? q : 0, i };
    })
    .filter((x) => x.base && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  if (!list.length) return "ru";
  for (const { base } of list) {
    if (base === "pl") return "pl";
    if (["ru", "uk", "be", "kk"].includes(base)) return "ru";
    if (base === "en") return "en";
  }
  return "en";
}

type Tpl = { re: RegExp; names: string[]; out: string };
const templates: Partial<Record<AdminLang, Tpl[]>> = {};
function compiled(lang: Exclude<AdminLang, "ru">): Tpl[] {
  const have = templates[lang];
  if (have) return have;
  const list: Tpl[] = [];
  for (const [ru, out] of Object.entries(DICTS[lang])) {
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
    list.push({ re: new RegExp(`^${src}$`), names, out });
  }
  // длинные шаблоны первыми: «Не меньше {n}» не должен перехватить более точный
  list.sort((a, b) => b.re.source.length - a.re.source.length);
  return (templates[lang] = list);
}

const fill = (s: string, vars: Record<string, unknown>) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

function inDict(lang: Exclude<AdminLang, "ru">, ru: string): string | null {
  const exact = DICTS[lang][ru];
  if (exact !== undefined) return exact;
  for (const t of compiled(lang)) {
    const m = t.re.exec(ru);
    // Подставленный кусок тоже может быть фразой («Поле «Название»: Заполните поле»).
    if (m) return fill(t.out, Object.fromEntries(t.names.map((n, i) => [n, inDict(lang, m[i + 1]) ?? m[i + 1]])));
  }
  return null;
}

/** Фраза на языке: своего перевода нет - польскому английский, иначе null (останется русский). */
function translate(lang: AdminLang, ru: string): string | null {
  if (lang === "ru" || !ru) return null;
  const one = (x: string) => inDict(lang, x) ?? (lang === "pl" ? inDict("en", x) : null);
  return one(ru) ?? (ru.includes("; ") ? ru.split("; ").map((p) => one(p) ?? p).join("; ") : null);
}

/** Перевод фразы админки. vars - подстановки {0}, {n}, {name}. */
export function __(ru: string, vars?: Record<string, unknown>): string {
  const out = translate(current, ru) ?? ru;
  return vars ? fill(out, vars) : out;
}

/** Перевод на заданный язык, без глобального состояния (сервер: сообщения владельцу из фоновой обработки). */
export function trIn(lang: AdminLang, ru: string, vars?: Record<string, unknown>): string {
  const out = translate(lang, ru) ?? ru;
  return vars ? fill(out, vars) : out;
}

/** Перевести поля ответа API: error, errors[].message, say (сообщения ядра на русском). */
export function translateBody(b: unknown): unknown {
  // Списки (массивы) и всё, что не объект, - как есть: переводятся только сообщения ядра.
  if (current === "ru" || !b || typeof b !== "object" || Array.isArray(b)) return b;
  const o = b as Record<string, unknown>;
  const out: Record<string, unknown> = { ...o };
  if (typeof o.error === "string") out.error = __(o.error);
  if (Array.isArray(o.errors)) out.errors = o.errors.map((e) => (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string" ? { ...e, message: __((e as { message: string }).message) } : e));
  if (typeof o.message === "string") out.message = __(o.message);
  return out;
}
