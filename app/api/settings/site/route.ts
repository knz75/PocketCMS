import { getSettings, setSetting } from "@/core/db/settings";
import { sql } from "@/core/db/pg";
import { cleanContacts } from "@/core/site/contacts";
import { isLanguage, SITE_KEYS, siteStrings } from "@/core/site/i18n";
import { isCurrency } from "@/core/site/money";
import { fail, guardAdmin, json, readJson } from "../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Свои надписи: только известные ключи, только отличающиеся от готового перевода. */
function cleanStrings(lang: string, raw: unknown): Record<string, string> {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const base = siteStrings(lang);
  const out: Record<string, string> = {};
  for (const k of SITE_KEYS) {
    const v = typeof src[k] === "string" ? (src[k] as string).trim().slice(0, 300) : "";
    if (v && v !== base[k]) out[k] = v;
  }
  return out;
}

/** Настройки сайта: название, описание, язык, контакты для клиентов (как «Общие настройки» в любой CMS). */
export async function GET() {
  const denied = await guardAdmin();
  if (denied) return denied;
  const s = await getSettings();
  const { contacts } = cleanContacts(s.contacts);
  const language = s.language ?? "ru";
  return json({
    project_name: s.project_name ?? "",
    tagline: s.tagline ?? "",
    language,
    languages: (s.languages ?? []).filter((l) => l !== language),
    currency: s.currency ?? "PLN",
    site_strings: s.site_strings ?? {},
    contacts,
  });
}

export async function POST(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const b = await readJson(req);
  const name = String(b.project_name ?? "").trim();
  if (!name || name.length > 100) return fail("Название сайта: 1-100 символов");
  const tagline = String(b.tagline ?? "").trim();
  if (tagline.length > 160) return fail("Описание: до 160 символов");
  const language = String(b.language ?? "");
  if (!isLanguage(language)) return fail("Выберите язык");
  const currency = String(b.currency ?? "").toUpperCase();
  if (!isCurrency(currency)) return fail("Выберите валюту");
  const c = cleanContacts(b.contacts);
  if (c.errors.length) return json({ error: c.errors.join("; "), errors: c.errors }, 400);
  await setSetting("project_name", name);
  await setSetting("tagline", tagline);
  await setSetting("language", language);
  // Другие языки сайта: до 10, без основного. Убранный язык - переводы остаются (вернули - снова на месте).
  const raw = Array.isArray(b.languages) ? b.languages : [];
  const languages = [...new Set(raw.filter((l): l is string => isLanguage(l) && l !== language))];
  if (languages.length > 10) return fail("Не больше 10 других языков");
  await setSetting("languages", languages);
  const prev = await getSettings();
  // Свои надписи хранятся по языкам: переключились на другой и обратно - правки не пропали.
  const all = { ...(prev.site_strings ?? {}) };
  for (const l of [language, ...languages]) {
    const mine = cleanStrings(l, (b.site_strings as Record<string, unknown> | undefined)?.[l]);
    if (Object.keys(mine).length) all[l] = mine;
    else delete all[l];
  }
  await setSetting("site_strings", all);
  // Валюта сайта. Цены не пересчитываются (как в Shopify) - меняется только валюта товаров.
  if ((prev.currency ?? "PLN") !== currency) {
    await setSetting("currency", currency);
    await sql()`update products set currency = ${currency}`.catch(() => {});
  }
  await setSetting("contacts", c.contacts);
  return json({ ok: true, contacts: c.contacts });
}
