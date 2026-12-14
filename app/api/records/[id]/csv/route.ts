import { NextResponse } from "next/server";
import { getBlock } from "@/core/registry";
import type { BlockSpec } from "@/core/declarative/spec";
import { decodeCsv, exportCsv, importCsv, MAX_CSV_BYTES } from "@/core/declarative/csv";
import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { fail, guardBlock, json, readJson } from "../../../_lib";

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

/** Загрузить таблицу: {file: base64, commit, skip_duplicates}. Без commit - только проверка. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const u = await guardBlock(id, true);
  if (u instanceof NextResponse) return u;
  const s = await specOf(id);
  if (!s) return fail("Блок не найден", 404);
  const b = await readJson(req);
  const bytes = Buffer.from(String(b.file ?? ""), "base64");
  if (!bytes.length) return fail("Выберите файл таблицы");
  if (bytes.length > MAX_CSV_BYTES) return fail("Файл больше 5 МБ", 413);
  const r = await importCsv(s, decodeCsv(bytes), { commit: b.commit === true, skipDuplicates: b.skip_duplicates !== false });
  if (!r.ok) return json(r, 422);
  if (r.added) await dispatch(serverModules);
  return json(r);
}
