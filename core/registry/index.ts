import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { sql } from "../db/pg";
import { validate } from "../validator";
import type { BlockRow, Manifest } from "./types";

export * from "./types";

const BLOCKS_DIR = path.join(process.cwd(), "blocks");

const manifestSchema = {
  $id: "core://manifest",
  type: "object",
  required: ["id", "title", "version", "publishes", "subscribes", "reads", "store_slots", "ui"],
  properties: {
    id: { type: "string", pattern: "^[a-z][a-z0-9_-]*$" },
    title: { type: "string", minLength: 1 },
    description: { type: "string" },
    version: { type: "string" },
    theme: { type: "boolean" },
    routes: { type: "number" },
    requires: { type: "array", items: { type: "string" } },
    publishes: { type: "array", items: { type: "string" } },
    subscribes: { type: "array", items: { type: "string" } },
    reads: { type: "array", items: { type: "string" } },
    store_slots: { type: "array", items: { type: "string" } },
    tables: { type: "array", items: { type: "string" } },
    ui: { type: "string" },
    stub: { type: "boolean" },
    admin_page: { type: "string", pattern: "^/admin/[a-z0-9/-]+$" },
    ai: {
      type: "object",
      additionalProperties: false,
      properties: { optional: { type: "boolean" }, required: { type: "boolean" } },
    },
  },
};

/** Все манифесты из /blocks/<папка>/manifest.json. Папка без манифеста - не блок. */
export async function scanManifests(): Promise<Manifest[]> {
  const dirs = await fs.readdir(BLOCKS_DIR, { withFileTypes: true });
  const out: Manifest[] = [];
  for (const d of dirs) {
    if (!d.isDirectory() || d.name.startsWith("_")) continue;
    const file = path.join(BLOCKS_DIR, d.name, "manifest.json");
    let raw: string;
    try {
      raw = await fs.readFile(file, "utf8");
    } catch {
      continue;
    }
    const m = JSON.parse(raw);
    const res = validate(manifestSchema, m);
    if (!res.ok) {
      console.error(`[registry] манифест ${d.name} невалиден`, res.errors);
      continue;
    }
    m.store_slots ??= [];
    out.push(m as Manifest);
  }
  return out;
}

/** Читает файл блока, указанный в манифесте (schema, prompt ...). */
export async function readBlockFile(blockId: string, rel: string): Promise<string> {
  const p = path.join(BLOCKS_DIR, blockId, rel);
  if (!p.startsWith(path.join(BLOCKS_DIR, blockId))) throw new Error("bad path");
  return fs.readFile(p, "utf8");
}

export async function listBlocks(): Promise<BlockRow[]> {
  return (await sql()`select id, title, manifest, status, config, kind, spec from blocks order by id`) as unknown as BlockRow[];
}

export async function getBlock(id: string): Promise<BlockRow | null> {
  const [b] = await sql()`select id, title, manifest, status, config, kind, spec from blocks where id = ${id}`;
  return (b as unknown as BlockRow) ?? null;
}

async function upsertBlocks(rows: { id: string; title: string; manifest: Manifest; status: string; config: object }[]) {
  await sql().begin(async (tx) => {
    for (const r of rows) {
      await tx`
        insert into blocks (id, title, manifest, status, config)
        values (${r.id}, ${r.title}, ${tx.json(r.manifest as never)}, ${r.status}, ${tx.json(r.config as never)})
        on conflict (id) do update set title = excluded.title, manifest = excluded.manifest,
          status = excluded.status, config = excluded.config`;
    }
  });
}

/** Установка: заполнить реестр из манифестов; выбранные - active, остальные - inactive. */
export async function installBlocks(selected: string[]) {
  const manifests = await scanManifests();
  const rows = manifests.map((m) => ({
    id: m.id,
    title: m.title,
    manifest: m,
    status: !m.stub && selected.includes(m.id) ? "active" : "inactive",
    config: {},
  }));
  await upsertBlocks(rows);
}

/**
 * Синхронизация с диском: новые папки блоков попадают в реестр (inactive),
 * у существующих обновляется манифест. Статус и config не трогаются.
 */
export async function syncRegistry(): Promise<BlockRow[]> {
  const manifests = await scanManifests();
  const existing = await listBlocks();
  const byId = new Map(existing.map((b) => [b.id, b]));
  const upserts = manifests.map((m) => {
    const cur = byId.get(m.id);
    return {
      id: m.id,
      title: m.title,
      manifest: m,
      status: cur ? (m.stub ? "inactive" : cur.status) : "inactive",
      config: cur?.config ?? {},
    };
  });
  if (upserts.length) await upsertBlocks(upserts);
  return listBlocks();
}

/**
 * Включить/выключить блок. Включение тянет за собой блоки из manifest.requires
 * (Витрина -> Товары); возвращает id всех включённых.
 */
export async function setBlockStatus(id: string, status: BlockRow["status"]): Promise<string[]> {
  if (status === "active") {
    const all = await listBlocks();
    const byId = new Map(all.map((b) => [b.id, b]));
    const order: string[] = [];
    const visit = (bid: string) => {
      if (order.includes(bid)) return;
      const b = byId.get(bid);
      if (!b) throw new Error(`Нет блока «${bid}»`);
      for (const r of b.manifest.requires ?? []) visit(r);
      order.push(bid);
    };
    visit(id);
    for (const bid of order) await setOneStatus(bid, "active");
    return order;
  }
  await setOneStatus(id, status);
  return [id];
}

async function setOneStatus(id: string, status: BlockRow["status"]) {
  const b = await getBlock(id);
  if (!b) throw new Error("block not found");
  if (b.manifest.stub && status === "active") throw new Error("Блок-заглушка не активируется");
  await sql().begin(async (tx) => {
    // Тема на сайте одна: включили новую - остальные выключаются.
    if (status === "active" && b.manifest.theme)
      await tx`update blocks set status = 'inactive' where id <> ${id} and (manifest->>'theme')::boolean is true`;
    await tx`update blocks set status = ${status} where id = ${id}`;
  });
}

/** Загруженный (декларативный) блок: записать или обновить описание. Статус не меняется. */
export async function saveDeclarativeBlock(m: Manifest, spec: unknown): Promise<"installed" | "updated"> {
  const cur = await getBlock(m.id);
  if (cur && cur.kind !== "declarative") throw new Error(`Блок «${m.id}» встроен в CMS - его нельзя заменить загрузкой`);
  if (cur?.spec) {
    const { remember, whoNow } = await import("../revisions");
    await remember("block", m.id, cur.spec, await whoNow());
  }
  await sql()`
    insert into blocks (id, title, manifest, status, config, kind, spec)
    values (${m.id}, ${m.title}, ${sql().json(m as never)}, 'inactive', '{}'::jsonb, 'declarative', ${sql().json(spec as never)})
    on conflict (id) do update set title = excluded.title, manifest = excluded.manifest, spec = excluded.spec`;
  return cur ? "updated" : "installed";
}

/**
 * Поставить и включить несколько загружаемых блоков разом (план проектировщика): одна транзакция -
 * либо все блоки записаны и включены, либо ничего не изменилось.
 */
export async function installDeclarativeBlocks(list: { manifest: Manifest; spec: unknown }[]): Promise<string[]> {
  await sql().begin(async (tx) => {
    for (const { manifest: m, spec } of list) {
      const [cur] = await tx`select kind from blocks where id = ${m.id} for update`;
      if (cur && cur.kind !== "declarative") throw new Error(`Блок «${m.id}» встроен в CMS - его нельзя заменить загрузкой`);
      if (m.stub) throw new Error("Блок-заглушка не активируется");
      await tx`
        insert into blocks (id, title, manifest, status, config, kind, spec)
        values (${m.id}, ${m.title}, ${tx.json(m as never)}, 'active', '{}'::jsonb, 'declarative', ${tx.json(spec as never)})
        on conflict (id) do update set title = excluded.title, manifest = excluded.manifest, spec = excluded.spec, status = 'active'`;
    }
  });
  return list.map((x) => x.manifest.id);
}

/** Удалить загруженный блок вместе с его записями. Встроенные блоки не удаляются. */
export async function removeDeclarativeBlock(id: string): Promise<number> {
  const b = await getBlock(id);
  if (!b) throw new Error("Блок не найден");
  if (b.kind !== "declarative") throw new Error("Встроенный блок можно только выключить");
  if (b.status === "active") throw new Error("Сначала выключите блок");
  const users = await sql()`
    select distinct b.title from blocks b, jsonb_array_elements(b.spec->'fields') f
    where b.kind = 'declarative' and b.id <> ${id} and f->>'type' = 'ref' and f->>'ref' = ${id}`;
  if (users.length) throw new Error(`На этот блок ссылается ${users.map((u) => `«${u.title}»`).join(", ")} - сначала уберите связь там или удалите тот блок`);
  const [{ n }] = await sql()`select count(*)::int as n from block_records where block_id = ${id}`;
  await sql()`delete from blocks where id = ${id}`;
  return n as number;
}

export async function setBlockConfig(id: string, patch: Record<string, unknown>) {
  const b = await getBlock(id);
  if (!b) throw new Error("block not found");
  await sql()`update blocks set config = ${sql().json({ ...b.config, ...patch } as never)} where id = ${id}`;
}
