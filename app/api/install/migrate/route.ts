import { isInstalled } from "@/core/db/settings";
import { migrate } from "@/core/migrations/runner";
import { json, notFound } from "../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Прогон миграций из /core/migrations по порядку, в одной транзакции,
 * через прямое подключение DATABASE_URL. После install_done = true - 404 навсегда
 * (обновления базы после установки применяются при старте сервера, см. instrumentation.ts).
 */
export async function POST() {
  if (await isInstalled().catch(() => false)) return notFound();
  const res = await migrate();
  return json(res, res.ok ? 200 : 500);
}

export async function GET() {
  if (await isInstalled().catch(() => false)) return notFound();
  return json({ hint: "POST для запуска миграций" });
}
