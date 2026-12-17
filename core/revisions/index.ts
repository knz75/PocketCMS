import "server-only";
import { sql } from "../db/pg";

/**
 * Версии: перед каждым изменением записи, страницы, оформления или описания блока ядро сохраняет
 * прежнее состояние. «Вернуть» - обычное сохранение старого состояния (с проверками), поэтому и
 * возврат можно отменить: текущее состояние перед ним тоже попадает в версии.
 * Хранятся последние 20 версий каждого объекта.
 */
export type RevKind = "record" | "page" | "theme" | "block";
export const REV_KINDS: RevKind[] = ["record", "page", "theme", "block"];
const KEEP = 20;

export interface Revision {
  id: number;
  kind: RevKind;
  ref: string;
  data: Record<string, unknown>;
  by_whom: string | null;
  created_at: string;
}

/** Кто меняет сейчас: сотрудник из сессии, правило или источник; вне запроса - никто. */
export async function whoNow(extra?: Record<string, unknown>): Promise<string | null> {
  if (extra?.by_rule) return "rule";
  if (extra?.source) return String(extra.source);
  if (extra?.by_whom) return String(extra.by_whom);
  try {
    const { currentStaff } = await import("../auth");
    return (await currentStaff())?.email ?? null;
  } catch {
    return null; // не в запросе (таймер, тест)
  }
}

/** Сравнение без учёта порядка ключей (jsonb в базе их переставляет). */
const stable = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}` : JSON.stringify(v ?? null);

/**
 * Запомнить состояние перед изменением. after - новое состояние: если ничего не меняется,
 * версия не нужна. Такое же, как последняя версия, - не дублируется.
 */
export async function remember(kind: RevKind, ref: string, data: unknown, byWhom: string | null = null, after?: unknown): Promise<void> {
  if (after !== undefined && stable(after) === stable(data)) return;
  const json = sql().json(data as never);
  const [last] = await sql()`select data = ${json}::jsonb as same from revisions where kind = ${kind} and ref = ${ref} order by id desc limit 1`;
  if (last?.same) return;
  await sql()`insert into revisions (kind, ref, data, by_whom) values (${kind}, ${ref}, ${json}, ${byWhom})`;
  await sql()`
    delete from revisions where kind = ${kind} and ref = ${ref}
      and id not in (select id from revisions where kind = ${kind} and ref = ${ref} order by id desc limit ${KEEP})`;
}

export async function listRevisions(kind: RevKind, ref: string): Promise<Revision[]> {
  return (await sql()`
    select id, kind, ref, data, by_whom, created_at from revisions
    where kind = ${kind} and ref = ${ref} order by id desc limit ${KEEP}`) as unknown as Revision[];
}

export async function getRevision(id: number): Promise<Revision | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const [r] = await sql()`select id, kind, ref, data, by_whom, created_at from revisions where id = ${id}`;
  return (r as unknown as Revision) ?? null;
}

export const sameData = (a: unknown, b: unknown) => stable(a) === stable(b);
const same = sameData;

/** Что отличается между двумя состояниями: ключи верхнего уровня (у записи - поля в data). */
export function changedKeys(before: Record<string, unknown> | null | undefined, after: Record<string, unknown> | null | undefined): string[] {
  const a = before ?? {};
  const b = after ?? {};
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k]));
}
