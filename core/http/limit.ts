/**
 * Счётчик попыток в памяти процесса: «не больше max за окно». Для одного сервера этого хватает;
 * после перезапуска счётчики обнуляются - это не страшно, окна короткие.
 */
type Store = Map<string, number[]>;
const g = globalThis as unknown as { __cmsLimits?: Map<string, Store> };
const stores: Map<string, Store> = (g.__cmsLimits ??= new Map());

export interface Limiter {
  /** Сколько раз уже было за окно (без записи новой попытки). */
  count(key: string): number;
  /** Записать попытку. */
  hit(key: string): void;
  /** Забыть ключ (например, после удачного входа). */
  reset(key: string): void;
  /** Через сколько секунд освободится место. */
  retryAfter(key: string): number;
}

export function limiter(name: string, max: number, windowMs: number): Limiter & { blocked(key: string): boolean } {
  let s = stores.get(name);
  if (!s) stores.set(name, (s = new Map()));
  const store = s;
  const fresh = (key: string, now = Date.now()) => {
    const list = (store.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length) store.set(key, list);
    else store.delete(key);
    return list;
  };
  return {
    count: (key) => fresh(key).length,
    blocked: (key) => fresh(key).length >= max,
    hit(key) {
      const list = fresh(key);
      list.push(Date.now());
      store.set(key, list);
      if (store.size > 20_000) store.clear(); // защита памяти от потока случайных ключей
    },
    reset: (key) => void store.delete(key),
    retryAfter(key) {
      const list = fresh(key);
      if (list.length < max) return 0;
      return Math.max(1, Math.ceil((list[0] + windowMs - Date.now()) / 1000));
    },
  };
}

/** IP клиента: за прокси - первый адрес из X-Forwarded-For, иначе X-Real-IP. Подделать можно, поэтому не единственная защита. */
export function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip")?.trim() || "local";
}
