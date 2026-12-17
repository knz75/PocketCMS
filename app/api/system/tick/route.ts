import { NextResponse } from "next/server";
import { isInstalled } from "@/core/db/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __lastTickCall?: number };

/**
 * Такт планировщика по адресу - для cron хостинга или любого внешнего планировщика
 * (там, где процесс засыпает или работает только во время запросов). Как wp-cron у WordPress:
 * без ключа, потому что делает только то, что и так положено по расписанию; чаще раза в 20 секунд - пропуск.
 */
async function handle() {
  if (!(await isInstalled().catch(() => false))) return NextResponse.json({ ok: false }, { status: 404 });
  const now = Date.now();
  if (g.__lastTickCall && now - g.__lastTickCall < 20_000) return NextResponse.json({ ok: true, skipped: true });
  g.__lastTickCall = now;
  (await import("@/core/scheduler/tasks")).registerCoreTasks();
  const r = await (await import("@/core/scheduler")).tick();
  return NextResponse.json({ ok: true, jobs: r.jobs.done + r.jobs.failed, periodic: r.periodic.length }, { headers: { "cache-control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
