import { NextResponse } from "next/server";
import { getBlock } from "@/core/registry";
import type { BlockSpec } from "@/core/declarative/spec";
import { exportCsv, importTable, MAX_CSV_BYTES } from "@/core/declarative/csv";
import { AttachError, tableFromFile } from "@/core/attach";
import { suggestMapping } from "@/core/declarative/import-ai";
import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { fail, guardBlock, json, readJson } from "../../../_lib";
import { JSON_MAX_ATTACH } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function specOf(id: string): Promise<BlockSpec | null> {
  const b = await getBlock(id);
  return b?.kind === "declarative" && b.spec ? (b.spec as BlockSpec) : null;
}

/** Скачать записи блока таблицей (CSV для Excel). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const u = await guardBlock(id, false);
  if (u instanceof NextResponse) return u;
  const s = await specOf(id);
  if (!s) return fail("Блок не найден", 404);
  const name = `${s.id}-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(await exportCsv(s), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}

/** Загрузить таблицу: {file: base64, name, commit, skip_duplicates, mapping?}. CSV или Excel (.xlsx). Без commit - только проверка. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const u = await guardBlock(id, true);
  if (u instanceof NextResponse) return u;
  const s = await specOf(id);
  if (!s) return fail("Блок не найден", 404);
  const b = await readJson(req, JSON_MAX_ATTACH);
  const bytes = Buffer.from(String(b.file ?? ""), "base64");
  if (!bytes.length) return fail("Выберите файл таблицы");
  if (bytes.length > MAX_CSV_BYTES) return fail("Файл больше 5 МБ", 413);
  let table: string[][];
  try {
    table = await tableFromFile(bytes, String(b.name ?? "table.csv"));
  } catch (e) {
    return fail(e instanceof AttachError ? e.message : "Не удалось прочитать таблицу", 422);
  }
  const opts = { commit: b.commit === true, skipDuplicates: b.skip_duplicates !== false };
  let mapping = Array.isArray(b.mapping) ? (b.mapping as unknown[]).map((x) => (typeof x === "string" ? x : null)) : undefined;
  let r = await importTable(s, table, { ...opts, mapping });
  // Колонки названы по-своему (чужая таблица, другой язык) - сопоставляет ИИ, человек видит итог до добавления.
  let ai = false;
  if (!r.ok && r.code === "no_title" && !mapping) {
    const m = await suggestMapping(s, table);
    if (m) {
      mapping = m;
      ai = true;
      r = await importTable(s, table, { ...opts, mapping });
    }
  }
  if (!r.ok) return json(r, 422);
  if (r.added) await dispatch(serverModules);
  return json({ ...r, ...(mapping ? { mapping } : {}), ...(ai ? { ai_mapped: true } : {}) });
}
