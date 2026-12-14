// Тестовая база: PostgreSQL в памяти (PGlite), своя на каждый файл тестов.
// Рабочая база в data/ не трогается: адрес задаётся через DATABASE_URL.
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { afterAll, beforeAll } from "vitest";

export function useTestDb(opts: { migrate?: boolean } = {}) {
  let db: PGlite;
  let server: PGLiteSocketServer;
  beforeAll(async () => {
    db = await PGlite.create(); // без папки - только в памяти
    server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0 });
    await server.start();
    process.env.DATABASE_URL = `postgresql://postgres:postgres@${server.getServerConn()}/postgres`;
    process.env.DATABASE_POOL_MAX = "1";
    if (opts.migrate !== false) {
      const { migrate } = await import("@/core/migrations/runner");
      const r = await migrate();
      if (!r.ok) throw new Error("Миграции не прошли: " + r.error);
    }
  });
  afterAll(async () => {
    const { sql } = await import("@/core/db/pg");
    await sql().end({ timeout: 1 });
    (globalThis as { __pg?: unknown }).__pg = undefined;
    await server.stop();
    await db.close();
  });
}
