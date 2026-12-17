import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "@/core/db/config";
import { migrate } from "@/core/migrations/runner";
import { BackupError, MAX_BACKUP, restoreBackup } from "@/core/backup";
import { fail, json } from "../../_lib";
import { readBody } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Приём данных при переносе на сервер. Работает только с одноразовым ключом, который
 * скрипт переноса кладёт в data/deploy-token (там лишь его отпечаток), и только изнутри
 * сервера через SSH-туннель. Запросы из интернета идут через Caddy: он не пропускает этот адрес
 * вовсе, а в X-Forwarded-For пишет настоящий адрес посетителя (Next.js сам добавляет туда адрес
 * соединения, для туннеля это 127.0.0.1). Ключ действует час и стирается после приёма.
 */
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/;
function fromThisServer(req: Request): boolean {
  const xff = req.headers.get("x-forwarded-for");
  return !xff || xff.split(",").every((a) => LOOPBACK.test(a.trim()));
}

export async function POST(req: Request) {
  if (!fromThisServer(req)) return fail("Not Found", 404);
  const file = path.join(dataDir(), "deploy-token");
  let hash: string;
  try {
    const st = fs.statSync(file);
    if (Date.now() - st.mtimeMs > 3600_000) {
      fs.rmSync(file, { force: true });
      return fail("Not Found", 404);
    }
    hash = fs.readFileSync(file, "utf8").trim();
  } catch {
    return fail("Not Found", 404);
  }
  const token = req.headers.get("x-deploy-token") ?? "";
  const got = crypto.createHash("sha256").update(token).digest();
  const want = Buffer.from(hash, "hex");
  if (want.length !== got.length || !crypto.timingSafeEqual(got, want)) return fail("Not Found", 404);

  const buf = await readBody(req, MAX_BACKUP).catch(() => null);
  if (!buf) return fail("Слишком большой файл", 413);
  const m = await migrate();
  if (!m.ok) return fail("База на сервере не готова: " + m.error, 500);
  try {
    const r = await restoreBackup(buf, req.headers.get("x-backup-password"));
    fs.rmSync(file, { force: true });
    // Сайт только что установлен копией: фоновые задачи стартуют сейчас, а не после перезапуска.
    (await import("@/core/scheduler/tasks")).registerCoreTasks();
    (await import("@/core/scheduler")).startScheduler();
    return json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof BackupError) return fail(e.message, 422);
    console.error("[receive]", e);
    return fail("Не удалось восстановить данные", 500);
  }
}
