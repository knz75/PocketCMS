import "server-only";
import { sql } from "../db/pg";
import { publish } from "../bus";
import { slugify } from "../text";
import type { FieldError } from "../registry/types";
import type { BlockSpec, SpecField } from "./spec";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RecordData = Record<string, string | number | boolean | null>;

export interface RecordRow {
  id: string;
  data: RecordData;
  slug: string;
  status: "draft" | "published";
  /** Этап из spec.statuses (null - у блока нет статусов) */
  stage: string | null;
  sort: number;
  created_at: string;
  updated_at: string;
}

const LIMIT: Record<string, number> = { text: 200, textarea: 2000, richtext: 20000, url: 500, email: 200, phone: 40 };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[+\d][\d\s()\-]{4,30}$/;

/** Тексты ошибок проверки: в админке - русские, в форме на сайте - на языке сайта. {n} - число. */
export interface CheckMsgs {
  required: string;
  number: string;
  min: string;
  max: string;
  long: string;
  choose: string;
  date: string;
  url: string;
  email: string;
  phone: string;
  consent: string;
}
export const RU_MSGS: CheckMsgs = {
  required: "Заполните поле",
  number: "Нужно число",
  min: "Не меньше {n}",
  max: "Не больше {n}",
  long: "Не длиннее {n} символов",
  choose: "Выберите вариант из списка",
  date: "Дата в формате ГГГГ-ММ-ДД",
  url: "Ссылка должна начинаться с http:// или https://",
  email: "Неверный e-mail",
  phone: "Неверный телефон",
  consent: "Нужно ваше согласие",
};
const n = (m: string, v: number) => m.replace("{n}", String(v));

/**
 * Привести значение поля к типу и проверить. Всё, чего нет в описании блока, отбрасывается.
 * Возвращает [значение, ошибка].
 */
function cleanValue(f: SpecField, raw: unknown, M: CheckMsgs = RU_MSGS): [string | number | boolean | null, string | null] {
  const empty = raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "");
  if (f.type === "checkbox") return [raw === true || raw === "true" || raw === "on", null];
  if (empty) return [null, f.required ? M.required : null];
  if (f.type === "number") {
    const num = typeof raw === "number" ? raw : Number(String(raw).replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(num)) return [null, M.number];
    if (f.min !== undefined && num < f.min) return [null, n(M.min, f.min)];
    if (f.max !== undefined && num > f.max) return [null, n(M.max, f.max)];
    return [num, null];
  }
  const s = String(raw).trim();
  if (f.type === "image") return UUID.test(s) ? [s.toLowerCase(), null] : [null, "Неверная картинка"];
  if (f.type === "file") return UUID.test(s) ? [s.toLowerCase(), null] : [null, "Неверный файл"];
  if (f.type === "ref") return UUID.test(s) ? [s.toLowerCase(), null] : [null, "Выберите запись из списка"];
  const max = f.max ?? LIMIT[f.type] ?? 200;
  if (s.length > max) return [null, n(M.long, max)];
  if (f.type === "select" && !f.options!.includes(s)) return [null, M.choose];
  if (f.type === "date" && (!DATE.test(s) || Number.isNaN(Date.parse(s)) || new Date(s + "T00:00:00Z").toISOString().slice(0, 10) !== s)) return [null, M.date];
  if (f.type === "url" && !/^https?:\/\/[^\s]+$/i.test(s)) return [null, M.url];
  if (f.type === "email" && !EMAIL.test(s)) return [null, M.email];
  if (f.type === "phone" && !PHONE.test(s)) return [null, M.phone];
  if (f.type === "text" || f.type === "select") return [s.replace(/\s+/g, " "), null];
  return [s, null];
}

export function cleanData(spec: BlockSpec, raw: unknown, M: CheckMsgs = RU_MSGS): { data: RecordData; errors: FieldError[] } {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const data: RecordData = {};
  const errors: FieldError[] = [];
  for (const f of spec.fields) {
    const [v, err] = cleanValue(f, src[f.key], M);
    if (err) errors.push({ field: f.key, message: err });
    data[f.key] = v;
  }
  return { data, errors };
}

/** Картинки должны быть в медиатеке. */
async function checkImages(spec: BlockSpec, data: RecordData): Promise<FieldError[]> {
  const ids = spec.fields.filter((f) => f.type === "image" && data[f.key]).map((f) => [f.key, String(data[f.key])] as const);
  if (!ids.length) return [];
  const found = new Set((await sql()`select id::text from media where id = any(${ids.map((x) => x[1])}::uuid[])`).map((r) => r.id as string));
  return ids.filter(([, id]) => !found.has(id)).map(([key]) => ({ field: key, message: "Картинка не найдена - загрузите заново" }));
}

/**
 * Файлы должны быть загружены - и тем, кто сохраняет: чужой id файла (из блока, к которому нет
 * доступа) в своё поле не подставить, иначе через свою запись открылся бы чужой файл.
 *  - значение не менялось - можно;
 *  - сотрудник: владелец - любой файл, остальные - свой только что загруженный (ещё не в записи);
 *  - посетитель (форма сайта): только файл, загруженный через форму и ещё не в записи;
 *  - ядро (правила, почта, вебхук, возврат версии) - без ограничений.
 */
async function checkFiles(spec: BlockSpec, data: RecordData, cur: RecordData | null = null, actor: Actor = null): Promise<FieldError[]> {
  const ids = spec.fields.filter((f) => f.type === "file" && data[f.key] && data[f.key] !== cur?.[f.key]).map((f) => [f.key, String(data[f.key])] as const);
  if (!ids.length) return [];
  const rows = await sql()`
    select f.id::text, f.source, f.uploaded_by::text,
      exists (select 1 from block_records r, jsonb_each_text(r.data) e where e.value = f.id::text) as attached
    from files f where f.id = any(${ids.map((x) => x[1])}::uuid[])`;
  const ok = new Set(
    rows
      .filter((r) => {
        if (!actor) return true;
        if (actor === "visitor") return r.source === "site" && !r.attached;
        return actor.role === "admin" || (!r.attached && r.uploaded_by === actor.id);
      })
      .map((r) => r.id as string)
  );
  return ids.filter(([, id]) => !ok.has(id)).map(([key]) => ({ field: key, message: "Файл не найден - загрузите заново" }));
}

/** Кто сохраняет запись: сотрудник, посетитель сайта или само ядро (null). */
type Actor = import("../auth").AuthUser | "visitor" | null | undefined;

/** Поля-связи должны указывать на существующие записи своего блока. */
async function checkRefs(spec: BlockSpec, data: RecordData): Promise<FieldError[]> {
  const errors: FieldError[] = [];
  for (const f of spec.fields) {
    if (f.type !== "ref" || !data[f.key]) continue;
    const [x] = await sql()`select 1 from block_records where block_id = ${f.ref!} and id = ${String(data[f.key])}`;
    if (!x) errors.push({ field: f.key, message: "Связанная запись не найдена - возможно, её удалили" });
  }
  return errors;
}

function orderBy(spec: BlockSpec) {
  if (spec.order === "title") return sql()`order by lower(data->>${spec.title_field})`;
  if (spec.order === "manual") return sql()`order by sort, created_at desc`;
  return sql()`order by created_at desc`;
}

export async function listRecords(spec: BlockSpec, opts: { publishedOnly?: boolean; limit?: number; stage?: string } = {}): Promise<RecordRow[]> {
  const rows = await sql()`
    select id, data, slug, status, stage, sort, created_at, updated_at from block_records
    where block_id = ${spec.id} ${opts.publishedOnly ? sql()`and status = 'published'` : sql()``}
    ${opts.stage ? sql()`and stage = ${opts.stage}` : sql()``}
    ${orderBy(spec)} limit ${opts.limit ?? 500}`;
  return rows as unknown as RecordRow[];
}

export async function getRecord(spec: BlockSpec, id: string): Promise<RecordRow | null> {
  if (!UUID.test(id)) return null;
  const [r] = await sql()`select id, data, slug, status, stage, sort, created_at, updated_at from block_records where block_id = ${spec.id} and id = ${id}`;
  return (r as unknown as RecordRow) ?? null;
}

export async function getRecordBySlug(spec: BlockSpec, slug: string): Promise<RecordRow | null> {
  const [r] = await sql()`
    select id, data, slug, status, stage, sort, created_at, updated_at from block_records
    where block_id = ${spec.id} and slug = ${slug} and status = 'published'`;
  return (r as unknown as RecordRow) ?? null;
}

async function freeSlug(spec: BlockSpec, base: string, exceptId: string | null): Promise<string> {
  const root = base || "item";
  for (let i = 1; i < 500; i++) {
    const s = i === 1 ? root : `${root}-${i}`;
    const [x] = await sql()`select 1 from block_records where block_id = ${spec.id} and slug = ${s} and id <> ${exceptId ?? "00000000-0000-0000-0000-000000000000"}`;
    if (!x) return s;
  }
  return `${root}-${Date.now()}`;
}

/** Создать или изменить запись. Проверка - только кодом ядра, по описанию блока. */
export async function saveRecord(
  spec: BlockSpec,
  body: { id?: unknown; data?: unknown; status?: unknown; sort?: unknown; stage?: unknown },
  opts: {
    quiet?: boolean;
    /** Добавить в события: откуда запись (source: mail) или что её изменило (by_rule) */
    extra?: Record<string, unknown>;
    /** Сотрудник, который сохраняет из админки (проверка файлов); без него - ядро */
    actor?: import("../auth").AuthUser;
  } = {}
): Promise<{ ok: true; id: string; event: { type: string; payload: Record<string, unknown> } } | { ok: false; errors: FieldError[] }> {
  const id = typeof body.id === "string" && body.id ? body.id : null;
  const cur = id ? await getRecord(spec, id) : null;
  if (id && !cur) return { ok: false, errors: [{ field: "_", message: "Запись не найдена - возможно, её удалили" }] };
  const { data, errors } = cleanData(spec, body.data);
  const st = pickStage(spec, body.stage, cur?.stage ?? null);
  if (st.error) errors.push({ field: "_stage", message: st.error });
  if (!errors.length) errors.push(...(await checkImages(spec, data)), ...(await checkFiles(spec, data, cur?.data ?? null, opts.actor ?? null)), ...(await checkRefs(spec, data)));
  if (errors.length) return { ok: false, errors };
  const stage = st.stage;

  const status = body.status === "draft" ? "draft" : "published";
  const sort = Number.isInteger(Number(body.sort)) ? Math.max(0, Math.min(100000, Number(body.sort))) : (cur?.sort ?? 100);
  const json = sql().json(data as never);
  let rid: string;
  if (cur) {
    // Прежнее состояние - в версии (кнопка «Вернуть»).
    const { remember, whoNow } = await import("../revisions");
    await remember("record", cur.id, { block: spec.id, data: cur.data, stage: cur.stage, status: cur.status, sort: cur.sort }, await whoNow(opts.extra), { block: spec.id, data, stage, status, sort });
    await sql()`
      update block_records set data = ${json}, status = ${status}, stage = ${stage}, sort = ${sort}, updated_at = now(),
        stage_at = case when stage is distinct from ${stage} then now() else stage_at end
      where id = ${cur.id}`;
    rid = cur.id;
  } else {
    const slug = await freeSlug(spec, slugify(String(data[spec.title_field] ?? "")), null);
    const [r] = await sql()`insert into block_records (block_id, data, slug, status, stage, sort) values (${spec.id}, ${json}, ${slug}, ${status}, ${stage}, ${sort}) returning id`;
    rid = r.id as string;
  }
  const event = { type: `${spec.id}.${cur ? "updated" : "created"}`, payload: { id: rid, ...(stage ? { stage } : {}), ...(opts.extra ?? {}) } };
  if (opts.quiet) return { ok: true, id: rid, event }; // импорт таблицы: одно общее событие вместо сотен
  await publish(event.type, event.payload);
  if (cur && cur.stage !== stage) await publish(`${spec.id}.status_changed`, { id: rid, from: cur.stage, to: stage, ...(opts.extra ?? {}) });
  return { ok: true, id: rid, event };
}

/** Изменить часть полей (и/или статус) записи, не трогая остальное: публикация, порядок, статус. Для правил и источников. */
export async function patchRecord(
  spec: BlockSpec,
  id: string,
  patch: { data?: Record<string, unknown>; stage?: string },
  extra: Record<string, unknown> = {}
): Promise<{ ok: true } | { ok: false; errors: FieldError[] }> {
  const cur = await getRecord(spec, id);
  if (!cur) return { ok: false, errors: [{ field: "_", message: "Запись не найдена - возможно, её удалили" }] };
  const r = await saveRecord(spec, { id, data: { ...cur.data, ...(patch.data ?? {}) }, status: cur.status, sort: cur.sort, stage: patch.stage ?? cur.stage }, { extra });
  return r.ok ? { ok: true } : r;
}

/**
 * Статус записи: переданный (если он есть в описании блока), иначе текущий, иначе первый.
 * Если у блока статусов нет - null.
 */
function pickStage(spec: BlockSpec, raw: unknown, current: string | null): { stage: string | null; error?: string } {
  const keys = spec.statuses?.map((x) => x.key) ?? [];
  if (!keys.length) return { stage: null };
  if (raw !== undefined && raw !== null && raw !== "") {
    return keys.includes(String(raw)) ? { stage: String(raw) } : { stage: null, error: "Такого статуса нет" };
  }
  return { stage: current && keys.includes(current) ? current : keys[0] };
}

/** Сменить статус записи (из списка в админке). Событие <id>.status_changed. */
export async function setRecordStage(spec: BlockSpec, id: string, stage: string): Promise<{ ok: boolean; error?: string }> {
  const cur = await getRecord(spec, id);
  if (!cur) return { ok: false, error: "Запись не найдена" };
  const st = pickStage(spec, stage, cur.stage);
  if (st.error || !st.stage) return { ok: false, error: st.error ?? "У блока нет статусов" };
  if (st.stage === cur.stage) return { ok: true };
  await sql()`update block_records set stage = ${st.stage}, stage_at = now(), updated_at = now() where id = ${cur.id}`;
  await publish(`${spec.id}.status_changed`, { id: cur.id, from: cur.stage, to: st.stage });
  return { ok: true };
}

/** Сколько записей в каждом статусе. */
export async function stageCounts(spec: BlockSpec): Promise<Record<string, number>> {
  const rows = await sql()`select coalesce(stage, '') as stage, count(*)::int as n from block_records where block_id = ${spec.id} group by 1`;
  return Object.fromEntries(rows.map((r) => [r.stage as string, r.n as number]));
}

export interface RefUsage {
  block_id: string;
  block_title: string;
  field: string;
  field_label: string;
  count: number;
  items: { id: string; title: string }[];
}

/** Какие записи других блоков ссылаются на эту запись (для "связанных" и защиты от удаления). */
export async function refUsage(spec: BlockSpec, id: string): Promise<RefUsage[]> {
  if (!UUID.test(id)) return [];
  const links = await sql()`
    select b.id, b.title, b.spec->>'title_field' as title_field, f->>'key' as key, f->>'label' as label
    from blocks b, jsonb_array_elements(b.spec->'fields') f
    where b.kind = 'declarative' and f->>'type' = 'ref' and f->>'ref' = ${spec.id}
    order by b.title`;
  const out: RefUsage[] = [];
  for (const l of links) {
    const where = sql()`where block_id = ${l.id as string} and data @> ${sql().json({ [l.key as string]: id.toLowerCase() } as never)}`;
    const [{ n }] = await sql()`select count(*)::int as n from block_records ${where}`;
    if (!n) continue;
    const items = await sql()`select id, coalesce(data->>${l.title_field as string}, '') as title from block_records ${where} order by created_at desc limit 20`;
    out.push({
      block_id: l.id as string,
      block_title: l.title as string,
      field: l.key as string,
      field_label: l.label as string,
      count: n as number,
      items: items.map((r) => ({ id: r.id as string, title: r.title as string })),
    });
  }
  return out;
}

/** Ссылка на связанную запись: название и адрес на сайте (если у того блока есть страницы записей). */
export interface RefInfo {
  title: string;
  href: string | null;
}

/** Названия связанных записей для показа: id -> {title, href}. */
export async function resolveRefs(spec: BlockSpec, rows: RecordData[]): Promise<Record<string, RefInfo>> {
  const out: Record<string, RefInfo> = {};
  for (const f of spec.fields.filter((x) => x.type === "ref")) {
    const ids = [...new Set(rows.map((d) => d[f.key]).filter((v): v is string => typeof v === "string" && UUID.test(v)))];
    if (!ids.length) continue;
    const [blk] = await sql()`select status, spec from blocks where id = ${f.ref!} and kind = 'declarative'`;
    const t = blk?.spec as BlockSpec | undefined;
    if (!t) continue;
    const recs = await sql()`
      select id, slug, status, coalesce(data->>${t.title_field}, '') as title from block_records
      where block_id = ${t.id} and id = any(${ids}::uuid[])`;
    const linkable = blk.status === "active" && !!t.site?.detail;
    for (const r of recs) out[r.id as string] = { title: r.title as string, href: linkable && r.status === "published" ? `/${t.site!.path}/${r.slug}` : null };
  }
  return out;
}

/** Варианты для поля-связи в форме: записи того блока (до 500). */
export async function refOptions(spec: BlockSpec, fieldKey: string): Promise<{ id: string; title: string }[]> {
  const f = spec.fields.find((x) => x.key === fieldKey && x.type === "ref");
  if (!f) return [];
  const [blk] = await sql()`select spec from blocks where id = ${f.ref!} and kind = 'declarative'`;
  const t = blk?.spec as BlockSpec | undefined;
  if (!t) return [];
  const rows = await sql()`
    select id, coalesce(data->>${t.title_field}, '') as title from block_records
    where block_id = ${t.id} order by lower(coalesce(data->>${t.title_field}, '')) limit 500`;
  return rows.map((r) => ({ id: r.id as string, title: r.title as string }));
}

/** Удалить запись. Если на неё ссылаются записи других блоков - отказ, ничего не удаляется. */
export async function deleteRecord(spec: BlockSpec, id: string): Promise<{ ok: boolean; error?: string }> {
  if (!UUID.test(id)) return { ok: false, error: "Запись не найдена" };
  const used = (await refUsage(spec, id)).filter((u) => !(u.block_id === spec.id && u.count === 1 && u.items[0]?.id === id));
  if (used.length) {
    const list = used.map((u) => `«${u.block_title}» (${u.count})`).join(", ");
    return { ok: false, error: `Нельзя удалить: на эту запись ссылаются ${list}. Сначала уберите связь в них или удалите их.` };
  }
  const r = await sql()`delete from block_records where block_id = ${spec.id} and id = ${id}`;
  // Задания по времени для удалённой записи больше не нужны.
  if (r.count) await sql()`update jobs set status = 'cancelled', done_at = now() where status = 'pending' and key like ${`rec:${spec.id}:${id}:%`}`;
  if (r.count) await publish(`${spec.id}.deleted`, { id });
  return r.count ? { ok: true } : { ok: false, error: "Запись не найдена" };
}

export async function setRecordStatus(spec: BlockSpec, id: string, status: "draft" | "published"): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const r = await sql()`update block_records set status = ${status}, updated_at = now() where block_id = ${spec.id} and id = ${id}`;
  if (r.count) await publish(`${spec.id}.updated`, { id });
  return r.count > 0;
}

/**
 * Запись от посетителя сайта (форма). Берутся только поля формы; запись - черновик
 * (на сайте не видна, пока её не опубликуют в админке), статус - первый.
 */
export async function submitForm(
  spec: BlockSpec,
  raw: unknown,
  M: CheckMsgs = RU_MSGS
): Promise<{ ok: true; id: string; event: { type: string; payload: Record<string, unknown> } } | { ok: false; errors: FieldError[] }> {
  if (!spec.form) return { ok: false, errors: [{ field: "_", message: "У блока нет формы" }] };
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const only = Object.fromEntries(spec.form.fields.map((k) => [k, src[k]]));
  const { data, errors } = cleanData(spec, only, M);
  const visible = errors.filter((e) => spec.form!.fields.includes(e.field));
  if (spec.form.consent && src._consent !== true) visible.push({ field: "_consent", message: M.consent });
  if (!visible.length) visible.push(...(await checkFiles(spec, data, null, "visitor")).filter((e) => spec.form!.fields.includes(e.field)));
  if (visible.length) return { ok: false, errors: visible };
  const stage = spec.statuses?.[0]?.key ?? null;
  const slug = await freeSlug(spec, slugify(String(data[spec.title_field] ?? "")) || "zayavka", null);
  const [r] = await sql()`
    insert into block_records (block_id, data, slug, status, stage) values (${spec.id}, ${sql().json(data as never)}, ${slug}, 'draft', ${stage})
    returning id`;
  const event = { type: `${spec.id}.created`, payload: { id: r.id as string, source: "site", ...(stage ? { stage } : {}) } };
  await publish(event.type, event.payload);
  return { ok: true, id: r.id as string, event };
}

export interface TotalValue {
  key: string;
  label: string;
  value: number | null;
  suffix?: string;
  public: boolean;
}

/**
 * Итоги записи по связанным записям других блоков: сумма или количество.
 * Блок-источник не установлен или описание изменилось - значение null («—»).
 */
export async function computeTotals(spec: BlockSpec, id: string): Promise<TotalValue[]> {
  if (!spec.totals?.length || !UUID.test(id)) return [];
  const out: TotalValue[] = [];
  for (const t of spec.totals) {
    const base = { key: t.key, label: t.label, suffix: t.suffix, public: !!t.public };
    let src: BlockSpec | undefined = t.block === spec.id ? spec : undefined;
    if (!src) {
      const [b] = await sql()`select spec from blocks where id = ${t.block} and kind = 'declarative'`;
      src = b?.spec as BlockSpec | undefined;
    }
    const link = src?.fields.find((f) => f.key === t.link && f.type === "ref" && f.ref === spec.id);
    const val = t.value ? src?.fields.find((f) => f.key === t.value && f.type === "number") : null;
    if (!src || !link || (t.op === "sum" && !val)) {
      out.push({ ...base, value: null });
      continue;
    }
    const cond = sql()`block_id = ${src.id} and data @> ${sql().json({ [t.link]: id.toLowerCase() } as never)}
      ${t.where && Object.keys(t.where).length ? sql()`and data @> ${sql().json(t.where as never)}` : sql()``}
      ${t.stages?.length ? sql()`and stage = any(${t.stages})` : sql()``}`;
    const [r] =
      t.op === "sum"
        ? await sql()`select coalesce(sum((data->>${t.value!})::numeric), 0) as v from block_records where ${cond}`
        : await sql()`select count(*)::int as v from block_records where ${cond}`;
    out.push({ ...base, value: Number(r.v) });
  }
  return out;
}

/** Метки «мало»: числовые поля с warn_below, значение меньше порога. */
export function lowWarnings(spec: BlockSpec, data: RecordData): string[] {
  return spec.fields
    .filter((f) => f.type === "number" && f.warn_below !== undefined && typeof data[f.key] === "number" && (data[f.key] as number) < f.warn_below!)
    .map((f) => `${f.label}: ${data[f.key]}${f.suffix ? " " + f.suffix : ""}`);
}
