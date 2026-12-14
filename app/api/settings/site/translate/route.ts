import { structured } from "@/core/llm";
import { BUILTIN, isLanguage, SITE_KEYS } from "@/core/site/i18n";
import { fail, guardAdmin, json, readJson } from "../../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Перевести встроенные надписи сайта на язык, для которого нет готового перевода (или заново).
 * Ничего не сохраняет: владелец проверяет перевод в «Настройках сайта» и нажимает «Сохранить».
 */
export async function POST(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const b = await readJson(req);
  const language = String(b.language ?? "");
  if (!isLanguage(language)) return fail("Выберите язык");
  const name = new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? language;
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["strings"],
    properties: {
      strings: { type: "object", additionalProperties: false, required: SITE_KEYS, properties: Object.fromEntries(SITE_KEYS.map((k) => [k, { type: "string" }])) },
    },
  };
  const res = await structured<{ strings: Record<string, string> }>({
    system: `You translate the built-in interface texts of a small website into ${name} (${language}).
These are buttons, form messages, payment page texts and labels that site visitors see.
Rules: natural, short, polite wording a native speaker would use on a website; keep {placeholders} exactly as they are; keep brand names (PayPal, BLIK, Stripe, WhatsApp) and "http://", "https://", "e-mail" formats; "kg" is the unit symbol commonly used in ${name}.
Answer JSON {"strings": {key: translation}} with every key.`,
    messages: [{ role: "user", content: JSON.stringify(BUILTIN.en) }],
    schema,
    block: "core",
    operation: "site_strings",
  });
  if (!res.ok) {
    const why: Record<string, string> = {
      disabled: "ИИ не подключён. Подключите его в «Настройки → ИИ» - или впишите надписи вручную.",
      quota: "Месячный лимит запросов к ИИ исчерпан.",
    };
    return fail(why[res.reason] ?? "ИИ сейчас не ответил, попробуйте ещё раз.", res.reason === "disabled" ? 409 : 502);
  }
  const out: Record<string, string> = {};
  for (const k of SITE_KEYS) {
    const v = String(res.data.strings?.[k] ?? "").trim().slice(0, 300);
    // Плейсхолдер потерялся - оставляем английский вариант этой строки.
    const need = BUILTIN.en[k].match(/\{\w+\}/g) ?? [];
    out[k] = v && need.every((p) => v.includes(p)) ? v : BUILTIN.en[k];
  }
  return json({ ok: true, strings: out });
}
