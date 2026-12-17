import { NextResponse } from "next/server";
import { getSettings } from "@/core/db/settings";
import { languagesOf } from "@/core/site/lang";
import { aiTranslate, canTranslate, loadTr, saveTr, trHref, trOverview, trSource, TrAiError, trStatus, type TrKind } from "@/core/translate";
import { fail, guardStaff, json, readJson } from "../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KINDS: TrKind[] = ["page", "record", "block", "site", "product"];

/** Язык - один из других языков сайта (основной не переводится). */
async function langOk(lang: string): Promise<boolean> {
  return languagesOf(await getSettings()).extra.includes(lang);
}

/** Оригинал и права. Нет прав - 404, как будто текста нет. */
async function source(kind: string, ref: string, u: Parameters<typeof canTranslate>[0]) {
  if (!KINDS.includes(kind as TrKind)) return null;
  const src = await trSource(kind as TrKind, ref);
  return src && canTranslate(u, src) ? src : null;
}

/** Ответ для окна перевода: тексты оригинала, переводы, что устарело, ссылка на сайт. */
async function view(src: NonNullable<Awaited<ReturnType<typeof source>>>, lang: string) {
  const tr = (await loadTr(src.kind, [src.ref], lang)).get(src.ref) ?? {};
  return {
    kind: src.kind,
    ref: src.ref,
    title: src.title,
    href: await trHref(src.path, lang),
    texts: src.texts.map((x) => ({ ...x, t: tr[x.path]?.t ?? "", outdated: !!tr[x.path]?.t && tr[x.path].src !== x.value, was: tr[x.path]?.src ?? null })),
    ...trStatus(src.texts, tr),
  };
}

/** ?lang=en - что переводить и насколько готово; ?lang=en&kind=page&ref=<id> - один текст для окна перевода. */
export async function GET(req: Request) {
  const u = await guardStaff(false);
  if (u instanceof NextResponse) return u;
  const q = new URL(req.url).searchParams;
  const lang = q.get("lang") ?? "";
  if (!(await langOk(lang))) return fail("Этого языка нет на сайте", 404);
  const kind = q.get("kind");
  if (!kind) return json({ items: await trOverview(lang, u) });
  const src = await source(kind, q.get("ref") ?? "", u);
  if (!src) return fail("Не найдено", 404);
  return json(await view(src, lang));
}

/**
 * {lang, kind, ref, values: {путь: перевод}} - сохранить.
 * {lang, kind, ref, ai: "missing" | "all", save?} - перевести ИИ (непереведённое и устаревшее или всё);
 * save - сразу сохранить (кнопка «Перевести всё недостающее»), иначе только вернуть для проверки.
 */
export async function POST(req: Request) {
  const u = await guardStaff(true);
  if (u instanceof NextResponse) return u;
  const b = await readJson(req);
  const lang = String(b.lang ?? "");
  if (!(await langOk(lang))) return fail("Этого языка нет на сайте", 404);
  const src = await source(String(b.kind ?? ""), String(b.ref ?? ""), u);
  if (!src) return fail("Не найдено", 404);

  if (b.ai) {
    const tr = (await loadTr(src.kind, [src.ref], lang)).get(src.ref) ?? {};
    const only = b.ai === "all" ? undefined : src.texts.filter((x) => !tr[x.path]?.t || tr[x.path].src !== x.value).map((x) => x.path);
    if (only && !only.length) return json({ ...(await view(src, lang)), values: {} });
    try {
      const values = await aiTranslate(src, lang, only);
      if (b.save) await saveTr(src, lang, values);
      return json({ ...(await view(src, lang)), values });
    } catch (e) {
      if (e instanceof TrAiError) return fail(e.message, e.status);
      throw e;
    }
  }
  const values = b.values && typeof b.values === "object" ? (b.values as Record<string, unknown>) : null;
  if (!values) return fail("Нет текстов");
  await saveTr(src, lang, values);
  return json(await view(src, lang));
}
