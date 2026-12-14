import "server-only";
import crypto from "node:crypto";
import { sql } from "../db/pg";
import { secretsKey } from "../db/config";

// AES-256-GCM. Формат: base64(iv).base64(tag).base64(ciphertext)
function key(): Buffer {
  const k = Buffer.from(secretsKey(), "base64");
  if (k.length !== 32) throw new Error("Ключ шифрования должен быть 32 байта в base64");
  return k;
}

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}

export function decrypt(packed: string): string {
  const [iv, tag, enc] = packed.split(".").map((s) => Buffer.from(s, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

/** Секрет блока или ядра (blockId = null). */
export async function setSecret(blockId: string | null, name: string, value: string) {
  const enc = encrypt(value);
  await sql().begin(async (tx) => {
    await tx`delete from secrets where block_id is not distinct from ${blockId} and name = ${name}`;
    await tx`insert into secrets (block_id, name, value_encrypted) values (${blockId}, ${name}, ${enc})`;
  });
}

export async function deleteSecret(blockId: string | null, name: string) {
  await sql()`delete from secrets where block_id is not distinct from ${blockId} and name = ${name}`;
}

export async function getSecret(blockId: string | null, name: string): Promise<string | null> {
  const [r] = await sql()`
    select value_encrypted from secrets
    where block_id is not distinct from ${blockId} and name = ${name}
    order by created_at desc limit 1`;
  return r ? decrypt(r.value_encrypted as string) : null;
}
