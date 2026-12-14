import "server-only";
import { sql } from "../db/pg";
import type { BlockServer, BusEvent, ServerModuleMap } from "../registry/types";
import { listBlocks } from "../registry";
import { kick } from "../notify/rules";

/** Записать событие в шину (таблица events). */
export async function publish(type: string, payload: Record<string, unknown>): Promise<number> {
  const [r] = await sql()`insert into events (type, payload) values (${type}, ${sql().json(payload as never)}) returning id`;
  return r.id as number;
}

/** Последний id события (точка отсчёта для подписчиков на клиенте). */
export async function lastEventId(): Promise<number> {
  const [r] = await sql()`select coalesce(max(id), 0) as id from events`;
  return Number(r.id);
}

/** События после afterId нужных типов (без payload - клиенту он не нужен). */
export async function readSince(afterId: number, types: string[]): Promise<{ id: number; type: string }[]> {
  if (!types.length) return [];
  const rows = await sql()`
    select id, type from events
    where id > ${afterId} and type = any(${types})
    order by id limit 100`;
  return rows.map((r) => ({ id: r.id as number, type: r.type as string }));
}

/**
 * Доставить необработанные события активным подписчикам и пометить processed_at.
 * Подписка берётся только из manifest.subscribes. Без воркеров: вызывается
 * синхронно после записи события. Строки блокируются (skip locked), чтобы два
 * параллельных запроса не доставили одно событие дважды.
 */
export async function dispatch(modules: ServerModuleMap): Promise<void> {
  const blocks = (await listBlocks()).filter((b) => b.status === "active");
  const servers = new Map<string, BlockServer>();

  await sql().begin(async (tx) => {
    const events = (await tx`
      select id, type, payload, created_at from events
      where processed_at is null order by id limit 50
      for update skip locked`) as unknown as BusEvent[];

    for (const ev of events) {
      for (const b of blocks) {
        if (!b.manifest.subscribes.includes(ev.type)) continue;
        const loader = modules[b.id]?.server;
        if (!loader) continue;
        if (!servers.has(b.id)) servers.set(b.id, (await loader()).default);
        const handler = servers.get(b.id)?.handlers?.[ev.type];
        if (!handler) continue;
        try {
          await handler(ev);
        } catch (e) {
          console.error(`[bus] ${b.id} не обработал ${ev.type}#${ev.id}`, e);
        }
      }
      await tx`update events set processed_at = now() where id = ${ev.id}`;
    }
  });
  // Уведомления - в фоне, запрос их не ждёт.
  kick();
}
