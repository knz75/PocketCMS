import "server-only";
import { sql } from "../db/pg";
import { every, JobError, registerJob } from "./index";

/**
 * Что делает планировщик ядра. Подключается один раз (instrumentation, адрес tick).
 * Модули ядра загружаются лениво - в момент работы, чтобы не тянуть всё при старте.
 */
const g = globalThis as unknown as { __tasksReady?: boolean };

async function specOf(blockId: string) {
  const [b] = await sql()`select spec from blocks where id = ${blockId} and kind = 'declarative'`;
  return (b?.spec as import("../declarative/spec").BlockSpec) ?? null;
}

export function registerCoreTasks() {
  if (g.__tasksReady) return;
  g.__tasksReady = true;

  // ---- задания по времени ----
  for (const [kind, status] of [["record.publish", "published"], ["record.unpublish", "draft"]] as const) {
    registerJob(kind, async (p) => {
      const spec = await specOf(String(p.block ?? ""));
      if (!spec) throw new JobError("Блок удалён");
      const { setRecordStatus } = await import("../declarative/records");
      if (!(await setRecordStatus(spec, String(p.id ?? ""), status))) throw new JobError("Запись удалена");
      const { kick } = await import("../notify/rules");
      kick();
      return status === "published" ? "опубликовано" : "снято с сайта";
    });
  }
  // Любое действие правил (статус, поле, ИИ, вебхук) в нужное время.
  registerJob("action", async (p) => {
    const { runAction, ActionError } = await import("../automation/actions");
    try {
      return await runAction(p as never);
    } catch (e) {
      throw e instanceof ActionError ? new JobError(e.message) : e;
    }
  });

  // ---- периодическая работа ----
  every("rules", 30_000, async () => (await import("../notify/rules")).rulesPass());
  every("reminders", 10 * 60_000, async () => (await import("../notify/rules")).remind());
  every("mail", 2 * 60_000, async () => (await import("../automation")).pollSources());
  every("backup", 3600_000, async () => {
    if (process.env.BACKUP_AUTO === "0") return;
    await (await import("../backup")).autoBackupIfDue();
  });
  every("cleanup", 6 * 3600_000, async () => {
    await (await import("../files")).cleanupOrphans();
    await (await import("../http/limit")).pruneRateHits();
    await (await import("../translate")).pruneTranslations();
    await sql()`delete from jobs where status in ('done', 'cancelled', 'failed') and coalesce(done_at, created_at) < now() - interval '90 days'`;
  });
}
