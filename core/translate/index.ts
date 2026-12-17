import "server-only";
import { cache } from "react";
import { sql } from "../db/pg";
import { getSettings } from "../db/settings";
import { getBlock, listBlocks } from "../registry";
import { specOf } from "../declarative/server";
import type { BlockSpec } from "../declarative/spec";
import { canUseBlock, type AuthUser } from "../auth";
import { structured } from "../llm";
import { cleanContacts } from "../site/contacts";
import { hrefIn, languagesOf, siteLang } from "../site/lang";
import type { Section } from "../sections";
import { applyTexts, blockTexts, getAt, pageTexts, productTexts, recordTexts, siteTexts, trStatus, type SiteTextSource, type TrData, type TrKind, type TrText } from "./texts";

/**
 * Переводы сайта на дополнительные языки. Оригинал пишется в админке как обычно (на основном языке),
 * перевод лежит рядом в таблице translations. На /en/... сайт показывает перевод, где он есть,
 * и оригинал там, где его нет, - страница не ломается из-за непереведённого текста.
 */

export * from "./texts";

/** Переводы нескольких объектов одного вида на язык: ref -> данные. */
export async function loadTr(kind: TrKind, refs: string[], lang: string): Promise<Map<string, TrData>> {
  if (!refs.length) return new Map();
  const rows = await sql()`select ref, data from translations where kind = ${kind} and lang = ${lang} and ref = any(${refs}::text[])`;
  return new Map(rows.map((r) => [r.ref as string, r.data as TrData]));
}

/** Язык страницы - не основной? Тогда вернуть его. */
async function foreign(): Promise<string | null> {
  const L = await siteLang();
  return L.lang === L.main ? null : L.lang;
}

// --- сайт: подмена текстов на языке страницы ---

export async function trPage<T extends { title?: string; body?: string; sections?: Section[] }>(id: string, page: T): Promise<T> {
  const lang = await foreign();
  if (!lang) return page;
  const tr = (await loadTr("page", [id], lang)).get(id);
  return applyTexts(page, pageTexts(page), tr);
}

/** Переводы подписей блоков за запрос: каждый блок - один раз. */
const blockTr = cache(async (id: string, lang: string) => (await loadTr("block", [id], lang)).get(id) ?? null);

/** Подписи блока на языке страницы. Варианты выбора не меняются (в записях хранится оригинал) - их подписи в option_labels. */
export async function trSpec(spec: BlockSpec): Promise<BlockSpec> {
  const lang = await foreign();
  if (!lang) return spec;
  const tr = await blockTr(spec.id, lang);
  if (!tr) return spec;
  const texts = blockTexts(spec);
  const isOption = (p: string) => /^fields\.\d+\.options\.\d+$/.test(p);
  const out = applyTexts(spec, texts, tr, isOption);
  const labels: Record<string, Record<string, string>> = {};
  for (const x of texts.filter((t) => isOption(t.path) && tr[t.path]?.t)) {
    const f = spec.fields[Number(x.path.split(".")[1])];
    (labels[f.key] ??= {})[x.value] = tr[x.path].t;
  }
  return Object.keys(labels).length ? { ...out, option_labels: labels } : out;
}

/** Записи блока на языке страницы. */
export async function trRecords<R extends { id: string; data: Record<string, unknown> }>(spec: BlockSpec, rows: R[]): Promise<R[]> {
  const lang = await foreign();
  if (!lang || !rows.length) return rows;
  const all = await loadTr("record", rows.map((r) => r.id), lang);
  return rows.map((r) => {
    const tr = all.get(r.id);
    return tr ? { ...r, data: applyTexts(r.data, recordTexts(spec, r.data), tr) } : r;
  });
}

/** Товары каталога на языке страницы. */
export async function trProducts<P extends { id: string; name?: string | null; description?: string | null; attributes?: { key: string; value: string }[] | null }>(rows: P[]): Promise<P[]> {
  const lang = await foreign();
  if (!lang || !rows.length) return rows;
  const all = await loadTr("product", rows.map((r) => r.id), lang);
  return rows.map((r) => applyTexts(r, productTexts(r), all.get(r.id)));
}

/** Тексты сайта (название, описание, контакты, объявление, подвал) на языке страницы. */
export const trSite = cache(async (src: SiteTextSource): Promise<SiteTextSource> => {
  const lang = await foreign();
  if (!lang) return src;
  const tr = (await loadTr("site", ["site"], lang)).get("site");
  return applyTexts(src, siteTexts(src), tr);
});

/** Тема сайта: объявление и подвал лежат в её настройках. */
async function themeBlock() {
  return (await listBlocks()).find((b) => b.status === "active" && b.manifest.theme) ?? null;
}

/** Оригиналы текстов сайта. */
export async function siteSource(): Promise<SiteTextSource> {
  const [s, theme] = await Promise.all([getSettings(), themeBlock()]);
  const c = cleanContacts(s.contacts).contacts;
  const cfg = (theme?.config ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return { project_name: s.project_name ?? "", tagline: s.tagline ?? "", address: c.address ?? "", hours: c.hours ?? "", announcement: str(cfg.announcement), footer: str(cfg.footer) };
}

// --- админка ---

export interface TrSource {
  kind: TrKind;
  ref: string;
  title: string;
  /** Блок (для прав): страницы - pages, запись - её блок; site - нет */
  block: string | null;
  texts: TrText[];
  /** Адрес на сайте без кода языка (нет своей страницы - null) */
  path: string | null;
}

/** Оригинал для перевода: что переводить и где это на сайте. */
export async function trSource(kind: TrKind, ref: string): Promise<TrSource | null> {
  if (kind === "site") {
    if (ref !== "site") return null;
    return { kind, ref, title: "Название, описание, контакты", block: null, texts: siteTexts(await siteSource()), path: "/" };
  }
  if (kind === "page") {
    if (!/^[0-9a-f-]{36}$/i.test(ref)) return null;
    const [p] = await sql()`select title, slug, body, sections, is_home from pages where id = ${ref}`;
    if (!p) return null;
    const page = { title: p.title as string, body: p.body as string, sections: (p.sections as Section[]) ?? [] };
    return { kind, ref, title: page.title, block: "pages", texts: pageTexts(page), path: p.is_home ? "/" : `/${p.slug}` };
  }
  if (kind === "block") {
    const b = await getBlock(ref);
    const spec = b ? specOf(b) : null;
    if (!spec) return null;
    return { kind, ref, title: spec.title, block: spec.id, texts: blockTexts(spec), path: spec.site ? `/${spec.site.path}` : spec.form?.path ? `/${spec.form.path}` : null };
  }
  if (!/^[0-9a-f-]{36}$/i.test(ref)) return null;
  if (kind === "product") {
    const [p] = await sql()`select name, description, attributes from products where id = ${ref}`;
    if (!p) return null;
    return { kind, ref, title: p.name as string, block: "products", texts: productTexts(p as never), path: `/catalog/${ref}` };
  }
  const [r] = await sql()`select block_id, data, slug from block_records where id = ${ref}`;
  if (!r) return null;
  const b = await getBlock(r.block_id as string);
  const spec = b ? specOf(b) : null;
  if (!spec) return null;
  const data = r.data as Record<string, unknown>;
  return {
    kind,
    ref,
    title: String(data[spec.title_field] ?? spec.item.name),
    block: spec.id,
    texts: recordTexts(spec, data),
    path: spec.site?.detail ? `/${spec.site.path}/${r.slug}` : null,
  };
}

/** Кто может переводить: название и подписи блоков - владелец; страницы и записи - кто может их править. */
export function canTranslate(u: AuthUser, src: Pick<TrSource, "kind" | "block">): boolean {
  if (u.role === "admin") return true;
  if (src.kind === "site" || src.kind === "block" || !src.block) return false;
  return canUseBlock(u, src.block, true);
}

/** Сохранить перевод: values - путь -> текст. Пустой текст - перевода нет. С каким оригиналом сверяться - запоминается. */
export async function saveTr(src: TrSource, lang: string, values: Record<string, unknown>): Promise<TrData> {
  const prev = (await loadTr(src.kind, [src.ref], lang)).get(src.ref) ?? {};
  const data: TrData = {};
  for (const x of src.texts) {
    const v = values[x.path];
    if (v === undefined) {
      if (prev[x.path]) data[x.path] = prev[x.path];
      continue;
    }
    const t = String(v ?? "").trim().slice(0, 20000);
    if (t) data[x.path] = { t, src: x.value };
  }
  if (Object.keys(data).length)
    await sql()`
      insert into translations (kind, ref, lang, data, updated_at) values (${src.kind}, ${src.ref}, ${lang}, ${sql().json(data as never)}, now())
      on conflict (kind, ref, lang) do update set data = excluded.data, updated_at = now()`;
  else await sql()`delete from translations where kind = ${src.kind} and ref = ${src.ref} and lang = ${lang}`;
  return data;
}

export interface TrItem {
  kind: TrKind;
  ref: string;
  title: string;
  /** Группа в списке: «Сайт», «Страницы», название блока */
  group: string;
  path: string | null;
  total: number;
  done: number;
  outdated: number;
}

/** Всё, что можно перевести на язык (что видит этот сотрудник), со степенью готовности. */
export async function trOverview(lang: string, u: AuthUser): Promise<TrItem[]> {
  const out: TrItem[] = [];
  const push = (src: TrSource, group: string, tr: TrData | undefined) => src.texts.length && out.push({ kind: src.kind, ref: src.ref, title: src.title, group, path: src.path, ...trStatus(src.texts, tr) });

  if (u.role === "admin") {
    const site = (await trSource("site", "site"))!;
    push(site, "Сайт", (await loadTr("site", ["site"], lang)).get("site"));
  }
  const blocks = (await listBlocks()).filter((b) => b.status === "active");
  if (blocks.some((b) => b.id === "pages") && canTranslate(u, { kind: "page", block: "pages" })) {
    const pages = await sql()`select id::text, title, slug, body, sections, is_home from pages order by is_home desc, sort, title`;
    const tr = await loadTr("page", pages.map((p) => p.id as string), lang);
    for (const p of pages) {
      const page = { title: p.title as string, body: p.body as string, sections: (p.sections as Section[]) ?? [] };
      push({ kind: "page", ref: p.id as string, title: page.title, block: "pages", texts: pageTexts(page), path: p.is_home ? "/" : `/${p.slug}` }, "Страницы", tr.get(p.id as string));
    }
  }
  // Товары - если каталог на сайте включён.
  if (blocks.some((b) => b.id === "showcase") && blocks.some((b) => b.id === "products") && canTranslate(u, { kind: "product", block: "products" })) {
    const rows = await sql()`select id::text, name, description, attributes from products where status = 'published' order by created_at desc limit 500`;
    const tr = await loadTr("product", rows.map((r) => r.id as string), lang);
    for (const r of rows)
      push({ kind: "product", ref: r.id as string, title: r.name as string, block: "products", texts: productTexts(r as never), path: `/catalog/${r.id}` }, "Товары", tr.get(r.id as string));
  }
  for (const b of blocks) {
    const spec = specOf(b);
    // Блок без страниц и формы на сайте - его тексты посетитель не видит, переводить нечего.
    if (!spec || (!spec.site && !spec.form) || !canTranslate(u, { kind: "record", block: spec.id })) continue;
    if (u.role === "admin") {
      const src = (await trSource("block", spec.id))!;
      push({ ...src, title: "Подписи на сайте" }, spec.title, (await loadTr("block", [spec.id], lang)).get(spec.id));
    }
    if (!spec.site) continue;
    const rows = await sql()`select id::text, data, slug from block_records where block_id = ${spec.id} and status = 'published' order by updated_at desc limit 500`;
    const tr = await loadTr("record", rows.map((r) => r.id as string), lang);
    for (const r of rows) {
      const data = r.data as Record<string, unknown>;
      push(
        { kind: "record", ref: r.id as string, title: String(data[spec.title_field] ?? spec.item.name), block: spec.id, texts: recordTexts(spec, data), path: spec.site.detail ? `/${spec.site.path}/${r.slug}` : null },
        spec.title,
        tr.get(r.id as string)
      );
    }
  }
  return out;
}

export class TrAiError extends Error {
  constructor(
    message: string,
    public status = 502
  ) {
    super(message);
  }
}

/**
 * Перевести тексты ИИ. only - какие пути (по умолчанию все). Возвращает путь -> перевод, ничего не сохраняет.
 * Большие страницы - частями, чтобы ответ модели не обрывался.
 */
export async function aiTranslate(src: TrSource, lang: string, only?: string[]): Promise<Record<string, string>> {
  const s = await getSettings();
  const { main } = languagesOf(s);
  const name = (c: string) => new Intl.DisplayNames(["en"], { type: "language" }).of(c) ?? c;
  const list = src.texts.filter((x) => !only || only.includes(x.path));
  const out: Record<string, string> = {};
  for (let i = 0; i < list.length; i += 40) {
    const part = list.slice(i, i + 40);
    const keys = part.map((_, j) => String(j));
    const res = await structured<{ t: Record<string, string> }>({
      system: `You translate website content from ${name(main)} (${main}) to ${name(lang)} (${lang}) for the site "${s.project_name ?? ""}".
Each value is one text of a page, product card, form or footer that site visitors read.
Rules: natural wording a native speaker would use on a website, same tone and length; keep Markdown (**bold**, lists, [text](link) - translate the link text, never the address), line breaks, emojis, numbers, prices, units, phone numbers, e-mail and web addresses, brand, product and personal names exactly as they are.
Answer JSON {"t": {key: translation}} with every key.`,
      messages: [{ role: "user", content: JSON.stringify(Object.fromEntries(part.map((x, j) => [String(j), x.value]))) }],
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["t"],
        properties: { t: { type: "object", additionalProperties: false, required: keys, properties: Object.fromEntries(keys.map((k) => [k, { type: "string" }])) } },
      },
      block: src.block ?? "core",
      operation: "translate",
    });
    if (!res.ok) {
      if (res.reason === "disabled") throw new TrAiError("ИИ не подключён", 409);
      if (res.reason === "quota") throw new TrAiError("Лимит запросов к ИИ исчерпан", 429);
      throw new TrAiError("ИИ не ответил, попробуйте ещё раз");
    }
    part.forEach((x, j) => {
      const v = String(res.data.t?.[String(j)] ?? "").trim();
      if (v) out[x.path] = v.slice(0, 20000);
    });
  }
  return out;
}

/** Ссылка на текст на сайте на нужном языке. */
export async function trHref(path: string | null, lang: string): Promise<string | null> {
  if (path === null) return null;
  const { main } = languagesOf(await getSettings());
  return hrefIn(lang, main, path);
}

/** Удалить переводы того, чего больше нет (страница, запись или блок удалены). */
export async function pruneTranslations(): Promise<number> {
  const rows = await sql()`
    delete from translations t where
      (t.kind = 'page' and not exists (select 1 from pages p where p.id::text = t.ref)) or
      (t.kind = 'record' and not exists (select 1 from block_records r where r.id::text = t.ref)) or
      (t.kind = 'product' and not exists (select 1 from products p where p.id::text = t.ref)) or
      (t.kind = 'block' and not exists (select 1 from blocks b where b.id = t.ref))
    returning 1`;
  return rows.length;
}

export { getAt };
