import crypto from "node:crypto";
import { sql } from "../db/pg";

/**
 * Счётчик попыток «не больше max за окно». Хранится в базе (таблица rate_hits): не обнуляется
 * после перезапуска и один на все процессы и серверы сайта. Ключ (адрес, e-mail) хранится хешем.
 * Старые отметки стирает очистка планировщика.
 */
export interface Limiter {
  /** Сколько раз уже было за окно (без записи новой попытки). */
  count(key: string): Promise<number>;
  blocked(key: string): Promise<boolean>;
  /** Записать попытку. */
  hit(key: string): Promise<void>;
  /** Проверить и сразу записать: true - лимит исчерпан (попытка не записана). */
  take(key: string): Promise<boolean>;
  /** Забыть ключ (например, после удачного входа). */
  reset(key: string): Promise<void>;
  /** Вернуть одну попытку, занятую take (удачный вход не считается неудачей). */
  undo(key: string): Promise<void>;
  /** Через сколько секунд освободится место. */
  retryAfter(key: string): Promise<number>;
}

const hash = (key: string) => crypto.createHash("sha256").update(key).digest("base64url").slice(0, 32);

export function limiter(name: string, max: number, windowMs: number): Limiter {
  const since = () => new Date(Date.now() - windowMs).toISOString();
  const count = async (key: string) => {
    const [r] = await sql()`select count(*)::int as n from rate_hits where name = ${name} and key = ${hash(key)} and at > ${since()}`;
    return r.n as number;
  };
  const hit = async (key: string) => {
    await sql()`insert into rate_hits (name, key, at) values (${name}, ${hash(key)}, ${new Date().toISOString()})`;
  };
  return {
    count,
    hit,
    blocked: async (key) => (await count(key)) >= max,
    /**
     * Атомарно: в одной транзакции с блокировкой по ключу - параллельные запросы с тем же ключом
     * ждут друг друга, и лимит не «проскакивает», даже если они пришли одновременно на разные серверы.
     */
    async take(key) {
      const k = hash(key);
      return sql().begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtextextended(${name + ":" + k}, 0))`;
        const [r] = await tx`select count(*)::int as n from rate_hits where name = ${name} and key = ${k} and at > ${since()}`;
        if ((r.n as number) >= max) return true;
        await tx`insert into rate_hits (name, key, at) values (${name}, ${k}, ${new Date().toISOString()})`;
        return false;
      });
    },
    reset: async (key) => void (await sql()`delete from rate_hits where name = ${name} and key = ${hash(key)}`),
    undo: async (key) =>
      void (await sql()`
        delete from rate_hits where ctid = (select ctid from rate_hits where name = ${name} and key = ${hash(key)} order by at desc limit 1)`),
    async retryAfter(key) {
      const rows = await sql()`select at from rate_hits where name = ${name} and key = ${hash(key)} and at > ${since()} order by at desc limit ${max}`;
      if (rows.length < max) return 0;
      // Место освободится, когда из окна выйдет самая старая из последних max попыток.
      const oldest = new Date(rows[rows.length - 1].at as string).getTime();
      return Math.max(1, Math.ceil((oldest + windowMs - Date.now()) / 1000));
    },
  };
}

/** Стереть отметки старше суток (из очистки планировщика). */
export async function pruneRateHits(): Promise<number> {
  return (await sql()`delete from rate_hits where at < now() - interval '1 day'`).count;
}

/** IPv4/IPv6 -> число (BigInt) и длина в битах; не адрес - null. */
function ipNum(ip: string): { n: bigint; bits: number } | null {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.replace(/^::ffff:/i, ""));
  if (v4) {
    const p = v4.slice(1).map(Number);
    if (p.some((x) => x > 255)) return null;
    return { n: BigInt(((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3]), bits: 32 };
  }
  if (!/^[0-9a-f:]+$/i.test(ip) || !ip.includes(":")) return null;
  const [l, r = ""] = ip.split("::");
  const L = l ? l.split(":") : [];
  const R = ip.includes("::") ? (r ? r.split(":") : []) : [];
  const parts = ip.includes("::") ? [...L, ...Array(8 - L.length - R.length).fill("0"), ...R] : L;
  if (parts.length !== 8) return null;
  return { n: parts.reduce((acc, h) => (acc << BigInt(16)) + BigInt(parseInt(h || "0", 16)), BigInt(0)), bits: 128 };
}

/** Адрес входит в сеть «адрес/маска» (или равен адресу). */
export function inCidr(ip: string, cidr: string): boolean {
  const [net, m] = cidr.split("/");
  const a = ipNum(ip);
  const b = ipNum(net);
  if (!a || !b || a.bits !== b.bits) return false;
  const mask = m === undefined ? a.bits : Number(m);
  if (!(mask >= 0 && mask <= a.bits)) return false;
  const shift = BigInt(a.bits - mask);
  return a.n >> shift === b.n >> shift;
}

/** Внутренние сети: прокси хостинга, Docker, сам сервер. Доверены всегда. */
const PRIVATE = ["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "169.254.0.0/16", "::1/128", "fc00::/7", "fe80::/10"];

/**
 * Адрес клиента. Цепочка X-Forwarded-For проходится справа налево: каждый доверенный прокси
 * дописывает адрес, от которого получил запрос, поэтому первый недоверенный адрес справа - настоящий
 * клиент, а всё левее мог подставить он сам. Доверенные - внутренние сети и TRUSTED_PROXIES
 * (через запятую, адреса или сети: например, диапазоны Cloudflare). Без прокси Next.js сам ставит
 * в заголовок адрес соединения, если клиент его не прислал.
 */
export function clientIp(req: Request): string {
  const trusted = [...PRIVATE, ...(process.env.TRUSTED_PROXIES ?? "").split(",").map((x) => x.trim()).filter(Boolean)];
  const isTrusted = (ip: string) => trusted.some((c) => inCidr(ip, c));
  const list = (req.headers.get("x-forwarded-for") ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  for (let i = list.length - 1; i >= 0; i--) if (!isTrusted(list[i])) return list[i];
  // Все адреса доверенные (запрос из своей сети) - самый левый.
  if (list.length) return list[0];
  return req.headers.get("x-real-ip")?.trim() || "local";
}
