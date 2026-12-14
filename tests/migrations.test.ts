import fs from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { migrate, pendingMigrations } from "@/core/migrations/runner";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

const tableExists = async (t: string) => (await sql()`select to_regclass(${"public." + t}) as r`)[0].r !== null;

describe("миграции", () => {
  useTestDb({ migrate: false });

  it("на пустой базе: всё по порядку, таблицы созданы", async () => {
    const all = (await fs.readdir("core/migrations")).filter((f) => f.endsWith(".sql")).sort();
    expect(await pendingMigrations()).toEqual(all);
    const r = await migrate();
    expect(r.ok).toBe(true);
    expect(r.progress.map((p) => p.file)).toEqual(all);
    expect(r.progress.every((p) => p.ok && !p.skipped)).toBe(true);
    for (const t of ["blocks", "events", "settings", "secrets", "media", "block_records", "master_sessions", "schema_migrations"]) expect(await tableExists(t), t).toBe(true);
    expect(await pendingMigrations()).toEqual([]);
  });

  it("повторный запуск ничего не применяет заново", async () => {
    const r = await migrate();
    expect(r.ok).toBe(true);
    expect(r.progress.every((p) => p.skipped)).toBe(true);
    const [{ n }] = await sql()`select count(*)::int as n from schema_migrations`;
    expect(n).toBe(r.progress.length);
  });

  it("сломанная миграция откатывается целиком и не помечается применённой", async () => {
    const realDir = fs.readdir;
    const realRead = fs.readFile;
    const dir = vi.spyOn(fs, "readdir").mockImplementation((async (p: string) => [...((await realDir(p)) as unknown as string[]), "998_good.sql", "999_broken.sql"]) as never);
    const read = vi.spyOn(fs, "readFile").mockImplementation((async (p: string, enc: BufferEncoding) => {
      if (String(p).endsWith("998_good.sql")) return "create table t_good (x int);";
      if (String(p).endsWith("999_broken.sql")) return "create table t_half (x int); select * from no_such_table;";
      return realRead(p, enc);
    }) as never);
    try {
      const r = await migrate();
      expect(r.ok).toBe(false);
      expect(r.progress.at(-1)).toMatchObject({ file: "999_broken.sql", ok: false });
      // Одна транзакция: ни хорошая, ни половина сломанной не остались
      expect(await tableExists("t_good")).toBe(false);
      expect(await tableExists("t_half")).toBe(false);
      expect(await pendingMigrations()).toEqual(["998_good.sql", "999_broken.sql"]);
    } finally {
      dir.mockRestore();
      read.mockRestore();
    }
    // Старые данные на месте, база рабочая
    expect(await pendingMigrations()).toEqual([]);
    expect(await tableExists("block_records")).toBe(true);
  });
});
