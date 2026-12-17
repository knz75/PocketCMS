import "server-only";
import crypto from "node:crypto";
import { promisify } from "node:util";
import { cookies, headers } from "next/headers";
import { sql } from "../db/pg";

// Авторизация ядра без внешних сервисов. Роли: admin - владелец (всё),
// editor - работает с записями разрешённых блоков, viewer - только смотрит.
// пароль - scrypt в таблице users, сессия - случайный токен в httpOnly cookie,
// в базе лежит только sha256 токена.

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number, opts: crypto.ScryptOptions) => Promise<Buffer>;
const PARAMS = { N: 16384, r: 8, p: 1 };
const MAXMEM = 64 * 1024 * 1024;
const COOKIE = "cms_session";
const TTL_DAYS = 30;

export type Role = "admin" | "editor" | "viewer";
export const ROLES: Role[] = ["admin", "editor", "viewer"];

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  /** С какими блоками можно работать (null - со всеми). У admin всегда все. */
  blocks: string[] | null;
}

/** Может ли пользователь открыть блок (write - менять данные). */
export function canUseBlock(u: AuthUser, blockId: string, write: boolean): boolean {
  if (u.role === "admin") return true;
  if (!ROLES.includes(u.role)) return false;
  if (write && u.role === "viewer") return false;
  return !u.blocks || u.blocks.includes(blockId);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64, { ...PARAMS, maxmem: MAXMEM });
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64"), hash.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, N, r, p, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scrypt(password, Buffer.from(salt, "base64"), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: MAXMEM,
  });
  return crypto.timingSafeEqual(actual, expected);
}

const tokenId = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

// Хеш-пустышка: проверка пароля для несуществующего email занимает то же время.
let dummyHash: Promise<string> | null = null;

export async function createUser(email: string, password: string, role: Role = "admin", blocks: string[] | null = null): Promise<AuthUser> {
  const [u] = await sql()`
    insert into users (email, password_hash, role, blocks)
    values (${email.trim().toLowerCase()}, ${await hashPassword(password)}, ${role}, ${role === "admin" ? null : blocks})
    returning id, email, role, blocks`;
  return u as unknown as AuthUser;
}

export async function countUsers(role = "admin"): Promise<number> {
  const [r] = await sql()`select count(*)::int as n from users where role = ${role}`;
  return r.n as number;
}

export async function httpsRequest(): Promise<boolean> {
  if (process.env.COOKIE_INSECURE === "1" || process.env.NODE_ENV !== "production") return false;
  try {
    const proto = (await headers()).get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase();
    return proto === "https";
  } catch {
    return true; // вне запроса - как раньше
  }
}

/** Проверить email и пароль, выставить cookie сессии. */
export async function signIn(email: string, password: string): Promise<AuthUser | null> {
  const [u] = await sql()`select id, email, role, blocks, password_hash from users where email = ${email.trim().toLowerCase()}`;
  dummyHash ??= hashPassword(crypto.randomBytes(16).toString("hex"));
  const ok = await verifyPassword(password, (u?.password_hash as string) ?? (await dummyHash));
  if (!u || !ok) return null;

  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + TTL_DAYS * 86_400_000);
  await sql()`insert into sessions (id, user_id, expires_at) values (${tokenId(token)}, ${u.id}, ${expires})`;
  await sql()`delete from sessions where expires_at < now()`;

  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    // secure - когда сайт открыт по https (хостинг или прокси сообщают это заголовком x-forwarded-proto).
    // По обычному http (сервер по IP, Docker без домена) браузер secure-cookie не примет - вход бы не работал.
    secure: await httpsRequest(),
    path: "/",
    expires,
  });
  return { id: u.id, email: u.email, role: u.role, blocks: u.blocks ?? null };
}

export async function signOut() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token) await sql()`delete from sessions where id = ${tokenId(token)}`;
  store.delete(COOKIE);
}

/** Пользователь текущего запроса или null. */
export async function currentUser(): Promise<AuthUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  // Ошибки базы не маскируем под "не вошёл": пусть будет честная 500.
  const [u] = await sql()`
    select u.id, u.email, u.role, u.blocks from sessions s join users u on u.id = s.user_id
    where s.id = ${tokenId(token)} and s.expires_at > now()`;
  return (u as unknown as AuthUser) ?? null;
}

export async function currentAdmin(): Promise<AuthUser | null> {
  const u = await currentUser();
  return u?.role === "admin" ? u : null;
}

/** Любой сотрудник: владелец, редактор или наблюдатель. */
export async function currentStaff(): Promise<AuthUser | null> {
  const u = await currentUser();
  return u && ROLES.includes(u.role) ? u : null;
}
