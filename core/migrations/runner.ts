import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { sql } from "../db/pg";

export interface MigrationResult {
  file: string;
  ok: boolean;
  skipped?: boolean;
  error?: string;
}

const DIR = path.join(process.cwd(), "core", "migrations");

async function files(): Promise<string[]> {
  return (await fs.readdir(DIR)).filter((f) => f.endsWith(".sql")).sort();
}

/**
 * Применяет ещё не применённые SQL-файлы из /core/migrations по порядку,
 * все в одной транзакции. Применённые записываются в schema_migrations,
 * поэтому новая версия CMS дообновляет базу сама.
 */
export async function migrate(): Promise<{ ok: boolean; progress: MigrationResult[]; error?: string }> {
  const progress: MigrationResult[] = [];
  try {
    await sql().begin(async (tx) => {
      // Один процесс за раз (две вкладки инсталлятора, два экземпляра сервера).
      await tx`select pg_advisory_xact_lock(7316001)`;
      await tx`create table if not exists schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )`;
      const done = new Set((await tx`select name from schema_migrations`).map((r) => r.name as string));
      for (const file of await files()) {
        if (done.has(file)) {
          progress.push({ file, ok: true, skipped: true });
          continue;
        }
        try {
          await tx.unsafe(await fs.readFile(path.join(DIR, file), "utf8"));
          await tx`insert into schema_migrations (name) values (${file})`;
          progress.push({ file, ok: true });
        } catch (e) {
          progress.push({ file, ok: false, error: (e as Error).message });
          throw e;
        }
      }
    });
    return { ok: true, progress };
  } catch (e) {
    return { ok: false, progress, error: (e as Error).message };
  }
}

/** Неприменённые миграции (после обновления файлов CMS). */
export async function pendingMigrations(): Promise<string[]> {
  const all = await files();
  try {
    const done = new Set((await sql()`select name from schema_migrations`).map((r) => r.name as string));
    return all.filter((f) => !done.has(f));
  } catch {
    return all;
  }
}
