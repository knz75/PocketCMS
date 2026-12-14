import "server-only";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./config";

/**
 * Встроенная база "попробовать на этом компьютере": PostgreSQL, собранный в WebAssembly (PGlite).
 * Ничего не нужно устанавливать: файлы базы лежат в data/pgdata. Внутри процесса CMS
 * поднимается локальный сокет 127.0.0.1:<свободный порт>, и остальной код работает
 * с ней как с обычной PostgreSQL. Для настоящего сайта - обычная PostgreSQL.
 */
const g = globalThis as unknown as { __embStart?: Promise<string>; __embUrl?: string };

export function embeddedUrl(): string | undefined {
  return g.__embUrl;
}

export function startEmbedded(): Promise<string> {
  if (!g.__embStart) {
    g.__embStart = (async () => {
      const { PGlite } = await import("@electric-sql/pglite");
      const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
      const dir = path.join(dataDir(), "pgdata");
      fs.mkdirSync(dir, { recursive: true }); // PGlite сам родительские папки не создаёт
      const db = await PGlite.create(dir);
      // Только 127.0.0.1: снаружи компьютера базу не видно.
      const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 4 });
      await server.start();
      g.__embUrl = `postgresql://postgres:postgres@${server.getServerConn()}/postgres`;
      console.log("[db] встроенная база запущена");
      return g.__embUrl;
    })().catch((e) => {
      g.__embStart = undefined;
      throw e;
    });
  }
  return g.__embStart;
}
