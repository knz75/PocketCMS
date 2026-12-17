import "server-only";
import { sql } from "../db/pg";

/**
 * Планировщик ядра. Два вида работы:
 *  - задания «в такое-то время сделать то-то» (таблица jobs): опубликовать запись, снять с сайта, любое
 *    зарегистрированное действие. Новый вид задания = registerJob, ядро не меняется;
 *  - периодическая работа (every): правила, проверка почты, автокопия, очистка. Время последнего запуска
 *    хранится в базе - после перезапуска или сна сервера просроченное выполняется сразу.
 * Всё запускает один такт (tick): свой таймер раз в 30 секунд и адрес /api/system/tick для внешнего
 * планировщика (cron хостинга) - на хостингах, где процесс засыпает или живёт только во время запроса.
 */

export type JobHandler = (params: Record<string, unknown>) => Promise<string | void>;
export class JobError extends Error {}

const g = globalThis as unknown as {
  __jobs?: Map<string, JobHandler>;
  __every?: Map<string, { ms: number; fn: () => Promise<unknown> }>;
  __tickBusy?: Promise<TickResult> | null;
  __tickTimer?: unknown;
};
const handlers: Map<string, JobHandler> = (g.__jobs ??= new Map());
const periodic: Map<string, { ms: number; fn: () => Promise<unknown> }> = (g.__every ??= new Map());

export function registerJob(kind: string, fn: JobHandler) {
  handlers.set(kind, fn);
}
export function every(name: string, ms: number, fn: () => Promise<unknown>) {
  periodic.set(name, { ms, fn });
}

export interface JobRow {
  id: number;
  kind: string;
  run_at: string;
  params: Record<string, unknown>;
  key: string | null;
  status: string;
  error: string | null;
}

/** Поставить задание. С key: прежнее ожидающее задание с тем же key заменяется. */
export async function schedule(kind: string, runAt: Date, params: Record<string, unknown> = {}, key: string | null = null): Promise<number> {
  if (!Number.isFinite(runAt.getTime())) throw new JobError("Неверная дата");
  return sql().begin(async (tx) => {
    if (key) await tx`update jobs set status = 'cancelled', done_at = now() where key = ${key} and status = 'pending'`;
    const [r] = await tx`insert into jobs (kind, run_at, params, key) values (${kind}, ${runAt.toISOString()}, ${tx.json(params as never)}, ${key}) returning id`;
    return Number(r.id);
  });
}

export async function cancelJob(key: string): Promise<boolean> {
  const r = await sql()`update jobs set status = 'cancelled', done_at = now() where key = ${key} and status = 'pending'`;
  return r.count > 0;
}

/** Ожидающие задания по началу ключа (например, все задания записи). */
export async function pendingJobs(keyPrefix: string): Promise<JobRow[]> {
  return (await sql()`
    select id, kind, run_at, params, key, status, error from jobs
    where status = 'pending' and key like ${keyPrefix.replace(/[%_\\]/g, "\\$&") + "%"} order by run_at`) as unknown as JobRow[];
}

const MAX_ATTEMPTS = 3;

/** Выполнить задания, срок которых наступил. */
export async function runDueJobs(limit = 50): Promise<{ done: number; failed: number }> {
  // Забрать пачку: pending -> running одной командой (второй такт те же задания не возьмёт).
  const rows = (await sql()`
    update jobs set status = 'running', attempts = attempts + 1
    where id in (select id from jobs where status = 'pending' and run_at <= now() order by run_at limit ${limit})
    returning id, kind, params, attempts`) as unknown as { id: number; kind: string; params: Record<string, unknown>; attempts: number }[];
  let done = 0;
  let failed = 0;
  for (const j of rows) {
    const fn = handlers.get(j.kind);
    try {
      if (!fn) throw new JobError("Неизвестное задание");
      const res = await fn(j.params ?? {});
      await sql()`update jobs set status = 'done', done_at = now(), error = null, result = ${res ? String(res).slice(0, 300) : null} where id = ${j.id}`;
      done++;
    } catch (e) {
      const msg = e instanceof JobError ? e.message : "Не удалось выполнить";
      if (!(e instanceof JobError)) console.error("[jobs]", j.kind, e);
      const again = j.attempts < MAX_ATTEMPTS && !(e instanceof JobError);
      await sql()`
        update jobs set status = ${again ? "pending" : "failed"}, error = ${msg},
          run_at = case when ${again} then now() + interval '5 minutes' else run_at end,
          done_at = case when ${again} then null else now() end
        where id = ${j.id}`;
      failed++;
    }
  }
  // Задания, «застрявшие» в running после падения сервера, - вернуть в очередь.
  await sql()`update jobs set status = 'pending' where status = 'running' and run_at < now() - interval '30 minutes' and attempts < ${MAX_ATTEMPTS}`;
  return { done, failed };
}

/** Периодическая работа, у которой подошёл срок. */
async function runPeriodic(): Promise<string[]> {
  const ran: string[] = [];
  const last = new Map(((await sql()`select name, last_run from task_runs`) as unknown as { name: string; last_run: string }[]).map((r) => [r.name, new Date(r.last_run).getTime()]));
  for (const [name, p] of periodic) {
    const at = last.get(name);
    if (at && Date.now() - at < p.ms - 1000) continue;
    await sql()`insert into task_runs (name, last_run) values (${name}, now()) on conflict (name) do update set last_run = now()`;
    try {
      await p.fn();
      ran.push(name);
    } catch (e) {
      console.error("[tick]", name, e);
    }
  }
  return ran;
}

export interface TickResult {
  jobs: { done: number; failed: number };
  periodic: string[];
}

/** Один такт. Если такт уже идёт - дождаться его, а не запускать второй параллельно. */
export function tick(): Promise<TickResult> {
  if (g.__tickBusy) return g.__tickBusy;
  const p = (async () => {
    try {
      const jobs = await runDueJobs();
      return { jobs, periodic: await runPeriodic() };
    } finally {
      g.__tickBusy = null;
    }
  })();
  g.__tickBusy = p;
  return p;
}

/** Свой таймер (обычный сервер, компьютер). */
export function startScheduler(ms = 30_000) {
  if (g.__tickTimer || process.env.SCHEDULER_AUTO === "0") return;
  const run = () => void tick().catch((e) => console.error("[tick]", e));
  setTimeout(run, 5_000).unref?.();
  const t = setInterval(run, ms);
  (t as { unref?: () => void }).unref?.();
  g.__tickTimer = t;
}
