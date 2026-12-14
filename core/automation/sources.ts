import "server-only";
import crypto from "node:crypto";
import { sql } from "../db/pg";
import { deleteSecret, getSecret, setSecret } from "../secrets";
import { saveRecord } from "../declarative/records";
import { checkFile, FileError, saveFile } from "../files";
import { dispatch } from "../bus";
import type { BlockSpec, SpecField } from "../declarative/spec";

/**
 * Источники - «разъём» для того, откуда в блоки приходят записи: входящая почта, входящий вебхук.
 * Источник только приносит данные (поля по своим именам + файлы); дальше всё как у записи из админки:
 * проверка полей ядром, событие «новая запись» (source: mail/webhook), правила (уведомить, ИИ, письмо клиенту).
 * Новый канал (мессенджер, маркетплейс) = новый элемент SOURCE_KINDS, ядро записей и правил не меняется.
 */

/** Что принёс источник: значения по именам источника и вложения. */
export interface Incoming {
  values: Record<string, unknown>;
  files?: { name: string; bytes: Buffer }[];
}

export interface SourceRow {
  id: string;
  kind: string;
  title: string;
  enabled: boolean;
  block_id: string;
  config: Record<string, unknown> & { map?: Record<string, string> };
  state: Record<string, unknown>;
  last_run: string | null;
  last_error: string | null;
  received: number;
  created_at: string;
}

export interface SourceField {
  key: string;
  label: string;
  type: "text" | "number" | "password";
  placeholder?: string;
}

export interface SourceKind {
  kind: string;
  label: string;
  /** Настройки подключения (пароль хранится зашифрованным, отдельно) */
  fields: SourceField[];
  /** Имена значений, которые приносит источник, - для сопоставления с полями блока */
  values: { key: string; label: string }[];
  /** Проверить настройки и пароль (подключиться); ошибка - SourceError с понятным текстом */
  check?: (config: Record<string, unknown>, secret: string | null) => Promise<void>;
  /** Забрать новое (для почты); state - что уже забрано */
  poll?: (src: SourceRow, secret: string | null) => Promise<{ items: Incoming[]; state: Record<string, unknown> }>;
}

export class SourceError extends Error {}

const kinds = new Map<string, SourceKind>();
export function registerSource(k: SourceKind) {
  kinds.set(k.kind, k);
}
export const sourceKinds = () => [...kinds.values()];
export const sourceKind = (kind: string) => kinds.get(kind);

registerSource({
  kind: "webhook",
  label: "Входящий вебхук",
  fields: [],
  values: [],
});

const secretName = (id: string) => `source:${id}`;
export const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

async function specOf(blockId: string): Promise<BlockSpec | null> {
  const [b] = await sql()`select spec from blocks where id = ${blockId} and kind = 'declarative' and status = 'active'`;
  return (b?.spec as BlockSpec) ?? null;
}

export async function listSources(): Promise<SourceRow[]> {
  return (await sql()`select id, kind, title, enabled, block_id, config, state, last_run, last_error, received, created_at from sources order by created_at`) as unknown as SourceRow[];
}

export async function getSource(id: string): Promise<SourceRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await sql()`select id, kind, title, enabled, block_id, config, state, last_run, last_error, received, created_at from sources where id = ${id}`;
  return (r as unknown as SourceRow) ?? null;
}

type Err = { field: string; message: string };

/**
 * Создать или изменить источник. Для вебхука при создании возвращается token - адрес показывается один раз.
 * password: пусто - оставить прежний.
 */
export async function saveSource(raw: unknown): Promise<{ ok: true; id: string; token?: string } | { ok: false; errors: Err[] }> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const errors: Err[] = [];
  const kind = sourceKind(String(b.kind ?? ""));
  if (!kind) return { ok: false, errors: [{ field: "kind", message: "Неизвестный источник" }] };
  const spec = await specOf(String(b.block_id ?? ""));
  if (!spec) errors.push({ field: "block_id", message: "Выберите блок" });
  const id = typeof b.id === "string" && b.id ? b.id : null;
  const cur = id ? await getSource(id) : null;
  if (id && !cur) return { ok: false, errors: [{ field: "_", message: "Источник не найден" }] };
  const inCfg = (b.config ?? {}) as Record<string, unknown>;
  const config: Record<string, unknown> = {};
  for (const f of kind.fields) {
    if (f.type === "password") continue;
    const v = f.type === "number" ? Math.trunc(Number(inCfg[f.key])) || null : String(inCfg[f.key] ?? "").trim().slice(0, 200);
    if (!v) errors.push({ field: f.key, message: f.label });
    config[f.key] = v;
  }
  // Сопоставление: поле блока -> имя значения источника (для вебхука - любое имя ключа JSON).
  const map: Record<string, string> = {};
  const inMap = (inCfg.map ?? {}) as Record<string, unknown>;
  for (const f of spec?.fields ?? []) {
    const v = typeof inMap[f.key] === "string" ? (inMap[f.key] as string).trim().slice(0, 100) : "";
    if (v) map[f.key] = v;
  }
  config.map = map;
  const pwField = kind.fields.find((f) => f.type === "password");
  const pw = pwField && typeof inCfg[pwField.key] === "string" ? (inCfg[pwField.key] as string) : "";
  if (pwField && !pw && !(id && (await getSecret(null, secretName(id))))) errors.push({ field: pwField.key, message: pwField.label });
  if (errors.length) return { ok: false, errors };
  if (kind.check) {
    try {
      await kind.check(config, pw || (id ? await getSecret(null, secretName(id)) : null));
    } catch (e) {
      return { ok: false, errors: [{ field: "_", message: e instanceof SourceError ? e.message : "Не удалось подключиться" }] };
    }
  }
  const title = String(b.title ?? "").trim().slice(0, 120) || `${kind.label} → ${spec!.title}`;
  const json = sql().json(config as never);
  let token: string | undefined;
  let rid: string;
  if (cur) {
    await sql()`update sources set title = ${title}, block_id = ${spec!.id}, config = ${json}, enabled = ${b.enabled !== false} where id = ${cur.id}`;
    rid = cur.id;
  } else {
    token = kind.kind === "webhook" ? crypto.randomBytes(24).toString("base64url") : undefined;
    const [r] = await sql()`
      insert into sources (kind, title, block_id, config, token_hash, enabled)
      values (${kind.kind}, ${title}, ${spec!.id}, ${json}, ${token ? hashToken(token) : null}, ${b.enabled !== false}) returning id`;
    rid = r.id as string;
  }
  if (pw) await setSecret(null, secretName(rid), pw);
  return { ok: true, id: rid, ...(token ? { token } : {}) };
}

/** Новый адрес вебхука (старый перестаёт работать). */
export async function newToken(id: string): Promise<string | null> {
  const src = await getSource(id);
  if (!src || src.kind !== "webhook") return null;
  const token = crypto.randomBytes(24).toString("base64url");
  await sql()`update sources set token_hash = ${hashToken(token)} where id = ${id}`;
  return token;
}

export async function deleteSource(id: string) {
  if (!(await getSource(id))) return;
  await deleteSecret(null, secretName(id));
  await sql()`delete from sources where id = ${id}`;
}

export async function setSourceEnabled(id: string, enabled: boolean) {
  await sql()`update sources set enabled = ${enabled} where id::text = ${id}`;
}

const norm = (x: string) => x.toLowerCase().replace(/[\s_\-.]+/g, "");

/** Значение источника -> строка для поля (объекты - JSON, списки - через запятую). */
function asText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.map(asText).join(", ");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/**
 * Значения источника -> данные записи. Сначала явное сопоставление, потом совпадение имён
 * (ключ или название поля), а всё, чему не нашлось места, - строками в первое большое текстовое поле.
 */
export function toRecordData(spec: BlockSpec, map: Record<string, string>, it: Incoming, keepRest = true): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  const used = new Set<string>();
  const byName = new Map(Object.keys(it.values).map((k) => [norm(k), k]));
  for (const f of spec.fields) {
    if (f.type === "image" || f.type === "file") continue;
    const src = map[f.key] ?? byName.get(norm(f.key)) ?? byName.get(norm(f.label));
    if (!src || !(src in it.values)) continue;
    used.add(src);
    const v = it.values[src];
    data[f.key] = f.type === "number" ? Number(String(v).replace(",", ".").replace(/[^\d.-]/g, "")) || null : f.type === "checkbox" ? !!v && v !== "0" && v !== "false" : asText(v);
  }
  // У источника с известным набором значений (почта) человек сам выбрал, что куда; у вебхука ключи любые.
  const rest = keepRest ? Object.keys(it.values).filter((k) => !used.has(k) && asText(it.values[k]).trim()) : [];
  // Остальное не теряется: строками в первое большое текстовое поле (после того, что там уже есть).
  const big = spec.fields.find((f) => (f.type === "textarea" || f.type === "richtext") && !data[f.key]) ?? spec.fields.find((f) => f.type === "textarea" || f.type === "richtext");
  if (rest.length && big) {
    const extra = rest.map((k) => (rest.length === 1 && /^(text|body|message)$/i.test(k) ? asText(it.values[k]) : `${k}: ${asText(it.values[k])}`)).join("\n");
    data[big.key] = (data[big.key] ? `${data[big.key]}\n\n${extra}` : extra).slice(0, big.type === "richtext" ? 20000 : 2000);
  }
  // Обязательное название - из первого непустого значения, чтобы запись не потерялась.
  const t = spec.fields.find((f) => f.key === spec.title_field);
  if (t && !String(data[t.key] ?? "").trim()) data[t.key] = asText(it.values.subject ?? it.values.title ?? it.values.name ?? Object.values(it.values).find((v) => asText(v).trim()) ?? "").slice(0, 200) || "—";
  return data;
}

/** Обрезать строки под лимиты полей и убрать то, что не проходит проверку, - запись из внешнего мира не должна теряться из-за формата. */
function fitField(f: SpecField, v: unknown): unknown {
  if (typeof v !== "string") return v;
  const lim: Record<string, number> = { text: 200, textarea: 2000, richtext: 20000, url: 500, email: 200, phone: 40 };
  const s = v.slice(0, lim[f.type] ?? 200);
  if (f.type === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
  if (f.type === "url") return /^https?:\/\//i.test(s) ? s : null;
  if (f.type === "select") return f.options?.includes(s) ? s : null;
  if (f.type === "date") return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
  return s;
}

/** Принять порцию от источника: записи в блок черновиками (как заявки с сайта: на сайт - только после проверки). */
export async function ingest(src: SourceRow, items: Incoming[]): Promise<{ added: number; errors: string[] }> {
  const spec = await specOf(src.block_id);
  if (!spec) return { added: 0, errors: ["Блок выключен или удалён"] };
  const errors: string[] = [];
  let added = 0;
  for (const it of items) {
    const raw = toRecordData(spec, src.config.map ?? {}, it, !sourceKind(src.kind)?.values.length);
    const data: Record<string, unknown> = {};
    for (const f of spec.fields) if (f.key in raw) data[f.key] = fitField(f, raw[f.key]);
    // Файлы - в файловые поля по порядку (что не подходит по типу - пропускается).
    const fileFields = spec.fields.filter((f) => f.type === "file");
    let fi = 0;
    for (const file of it.files ?? []) {
      if (fi >= fileFields.length) break;
      try {
        checkFile(file.bytes, file.name);
        data[fileFields[fi++].key] = (await saveFile(file.bytes, file.name, src.kind === "mail" ? "mail" : "webhook")).id;
      } catch (e) {
        if (!(e instanceof FileError)) throw e;
      }
    }
    const r = await saveRecord(spec, { data, status: "draft" }, { extra: { source: src.kind, source_id: src.id } });
    if (r.ok) added++;
    else errors.push(r.errors.map((e) => e.message).join("; "));
  }
  await sql()`
    update sources set received = received + ${added}, last_run = now(),
      last_error = ${errors.length ? errors.slice(0, 3).join(" | ").slice(0, 500) : null}
    where id = ${src.id}`;
  return { added, errors };
}

/** Входящий вебхук: найти источник по секретной части адреса. */
export async function sourceByToken(token: string): Promise<SourceRow | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [r] = await sql()`
    select id, kind, title, enabled, block_id, config, state, last_run, last_error, received, created_at
    from sources where token_hash = ${hashToken(token)} and kind = 'webhook'`;
  return (r as unknown as SourceRow) ?? null;
}

/** Забрать новое у источников, которые умеют забирать сами (почта). */
export async function pollSources(onlyId?: string): Promise<{ added: number; error: string | null }> {
  let added = 0;
  let error: string | null = null;
  for (const src of await listSources()) {
    if (onlyId ? src.id !== onlyId : !src.enabled) continue;
    const kind = sourceKind(src.kind);
    if (!kind?.poll) continue;
    try {
      const { items, state } = await kind.poll(src, await getSecret(null, secretName(src.id)));
      await sql()`update sources set state = ${sql().json(state as never)} where id = ${src.id}`;
      const r = await ingest(src, items);
      if (!items.length) await sql()`update sources set last_run = now(), last_error = null where id = ${src.id}`;
      added += r.added;
      if (r.errors.length) error = r.errors[0];
    } catch (e) {
      const msg = e instanceof SourceError ? e.message : "Не удалось подключиться";
      if (!(e instanceof SourceError)) console.error("[sources]", e);
      await sql()`update sources set last_run = now(), last_error = ${msg} where id = ${src.id}`;
      error = msg;
    }
  }
  if (added) await dispatch((await import("../../blocks/_generated/server")).serverModules).catch(() => {});
  return { added, error };
}

const g = globalThis as unknown as { __srcTimer?: ReturnType<typeof setInterval>; __srcBusy?: boolean };

/** Раз в 2 минуты - проверить почту. */
export function startSourcesTimer() {
  if (g.__srcTimer) return;
  const t = setInterval(() => {
    if (g.__srcBusy) return;
    g.__srcBusy = true;
    pollSources()
      .catch((e) => console.error("[sources]", e))
      .finally(() => (g.__srcBusy = false));
  }, 120_000);
  (t as { unref?: () => void }).unref?.();
  g.__srcTimer = t;
}
