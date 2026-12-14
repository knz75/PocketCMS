import "server-only";
import { randomBytes } from "node:crypto";

// Черновики для живого предпросмотра (оформление, страница): лежат в памяти сервера 30 минут.
// Сайт по ссылке с кодом черновика рисуется так, будто черновик уже сохранён. В базу ничего не пишется.

const TTL = 30 * 60_000;
const MAX = 200;

interface Entry {
  kind: string;
  data: unknown;
  at: number;
}

// globalThis: один склад на процесс, даже если модуль загружен несколько раз (разные маршруты).
const g = globalThis as unknown as { __cmsPreview?: Map<string, Entry> };
const store = (g.__cmsPreview ??= new Map());

const TOKEN = /^[0-9a-f]{32}$/;

/** Сохранить черновик; token - чтобы обновлять тот же черновик, не плодя новые. */
export function putPreview(kind: string, data: unknown, token?: string): string {
  const now = Date.now();
  for (const [k, v] of store) if (now - v.at > TTL) store.delete(k);
  if (store.size >= MAX) store.delete(store.keys().next().value!);
  const t = token && TOKEN.test(token) && store.get(token)?.kind === kind ? token : randomBytes(16).toString("hex");
  store.set(t, { kind, data, at: now });
  return t;
}

export function getPreview<T>(kind: string, token: unknown): T | null {
  if (typeof token !== "string" || !TOKEN.test(token)) return null;
  const e = store.get(token);
  if (!e || e.kind !== kind || Date.now() - e.at > TTL) return null;
  return e.data as T;
}
