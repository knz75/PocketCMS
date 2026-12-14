import "server-only";
import { sql } from "../db/pg";
import type { FieldError } from "../registry/types";
import { createUser, hashPassword, ROLES, type Role } from "./index";

// Управление сотрудниками (только владелец). Пароль задаёт владелец и передаёт человеку сам;
// при смене пароля, роли или доступа старые входы этого человека закрываются.

export interface UserRow {
  id: string;
  email: string;
  role: Role;
  blocks: string[] | null;
  created_at: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 10;

export async function listUsers(): Promise<UserRow[]> {
  return (await sql()`select id, email, role, blocks, created_at from users order by created_at`) as unknown as UserRow[];
}

async function admins(): Promise<number> {
  const [r] = await sql()`select count(*)::int as n from users where role = 'admin'`;
  return r.n as number;
}

async function cleanBlocks(raw: unknown): Promise<string[] | null> {
  if (raw === null || raw === undefined) return null;
  const ids = new Set((await sql()`select id from blocks`).map((r) => r.id as string));
  return [...new Set((Array.isArray(raw) ? raw : []).map(String))].filter((id) => ids.has(id));
}

export async function addUser(b: { email?: unknown; password?: unknown; role?: unknown; blocks?: unknown }): Promise<{ ok: true; user: UserRow } | { ok: false; errors: FieldError[] }> {
  const email = String(b.email ?? "").trim().toLowerCase();
  const password = String(b.password ?? "");
  const role = String(b.role ?? "editor") as Role;
  const errors: FieldError[] = [];
  if (!EMAIL.test(email)) errors.push({ field: "email", message: "Неверный e-mail" });
  if (password.length < MIN_PASSWORD) errors.push({ field: "password", message: `Пароль - не короче ${MIN_PASSWORD} символов` });
  if (!ROLES.includes(role)) errors.push({ field: "role", message: "Неизвестная роль" });
  if (!errors.length) {
    const [dup] = await sql()`select 1 from users where email = ${email}`;
    if (dup) errors.push({ field: "email", message: "Такой пользователь уже есть" });
  }
  if (errors.length) return { ok: false, errors };
  const u = await createUser(email, password, role, await cleanBlocks(b.blocks));
  const [row] = await sql()`select id, email, role, blocks, created_at from users where id = ${u.id}`;
  return { ok: true, user: row as unknown as UserRow };
}

export async function updateUser(selfId: string, b: { id?: unknown; role?: unknown; blocks?: unknown; password?: unknown }): Promise<{ ok: boolean; error?: string }> {
  const id = String(b.id ?? "");
  const [cur] = await sql()`select id, role from users where id::text = ${id}`;
  if (!cur) return { ok: false, error: "Пользователь не найден" };
  if (b.password !== undefined) {
    const pw = String(b.password);
    if (pw.length < MIN_PASSWORD) return { ok: false, error: `Пароль - не короче ${MIN_PASSWORD} символов` };
    await sql()`update users set password_hash = ${await hashPassword(pw)} where id = ${cur.id}`;
    if (cur.id !== selfId) await sql()`delete from sessions where user_id = ${cur.id}`;
    return { ok: true };
  }
  const role = String(b.role ?? cur.role) as Role;
  if (!ROLES.includes(role)) return { ok: false, error: "Неизвестная роль" };
  if (cur.id === selfId && role !== "admin") return { ok: false, error: "Свою роль владельца снять нельзя - иначе некому будет управлять сайтом" };
  const blocks = role === "admin" ? null : await cleanBlocks(b.blocks);
  await sql()`update users set role = ${role}, blocks = ${blocks} where id = ${cur.id}`;
  if (cur.id !== selfId) await sql()`delete from sessions where user_id = ${cur.id}`;
  return { ok: true };
}

export async function deleteUser(selfId: string, id: string): Promise<{ ok: boolean; error?: string }> {
  if (id === selfId) return { ok: false, error: "Себя удалить нельзя" };
  const [cur] = await sql()`select id, role from users where id::text = ${id}`;
  if (!cur) return { ok: false, error: "Пользователь не найден" };
  if (cur.role === "admin" && (await admins()) <= 1) return { ok: false, error: "Это последний владелец" };
  await sql()`delete from sessions where user_id = ${cur.id}`;
  await sql()`delete from users where id = ${cur.id}`;
  return { ok: true };
}
