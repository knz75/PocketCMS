import { NextResponse } from "next/server";
import { getBlock } from "@/core/registry";
import { REV_KINDS, type RevKind } from "@/core/revisions";
import { getRevision, restoreRevision, RestoreError, revisionItems } from "@/core/revisions/restore";
import type { BlockSpec } from "@/core/declarative/spec";
import { serverModules } from "@/blocks/_generated/server";
import { fail, guardAdmin, guardBlock, json, readJson } from "../_lib";
import { dispatch } from "@/core/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Кто может смотреть и возвращать версии: запись - кто работает с блоком, страницы и оформление - их блоки, описание блока - владелец. */
async function guard(kind: RevKind, block: string, write: boolean): Promise<NextResponse | null> {
  if (kind === "block") return guardAdmin();
  const id = kind === "page" ? "pages" : kind === "theme" ? "theme" : block;
  const u = await guardBlock(id, write);
  return u instanceof NextResponse ? u : null;
}

async function specFor(kind: RevKind, block: string): Promise<BlockSpec | null> {
  if (kind !== "record") return null;
  const b = await getBlock(block);
  return b?.kind === "declarative" ? ((b.spec as BlockSpec) ?? null) : null;
}

/** ?kind=record&block=parts&ref=<id> - список версий; ?id=<версия> - одна версия целиком (посмотреть до возврата). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.has("id")) {
    const rev = await getRevision(Number(u.searchParams.get("id")));
    if (!rev) return fail("Версия не найдена", 404);
    const denied = await guard(rev.kind, rev.kind === "record" ? String(rev.data.block ?? "") : "", false);
    if (denied) return denied;
    return json({ id: rev.id, at: rev.created_at, data: rev.data });
  }
  const kind = u.searchParams.get("kind") as RevKind;
  const ref = u.searchParams.get("ref") ?? "";
  const block = u.searchParams.get("block") ?? "";
  if (!REV_KINDS.includes(kind) || !ref) return fail("Неверный запрос");
  const denied = await guard(kind, block, false);
  if (denied) return denied;
  return json({ items: await revisionItems(kind, ref, await specFor(kind, block)) });
}

/** {id, block} - вернуть версию. */
export async function POST(req: Request) {
  const b = await readJson(req);
  const rev = await getRevision(Number(b.id));
  if (!rev) return fail("Версия не найдена", 404);
  const block = rev.kind === "record" ? String(rev.data.block ?? "") : "";
  const denied = await guard(rev.kind, block, true);
  if (denied) return denied;
  const pages = rev.kind === "page" ? (await serverModules.pages?.server?.())?.default : undefined;
  const theme = rev.kind === "theme" ? (await serverModules.theme?.server?.())?.default : undefined;
  try {
    await restoreRevision(rev, {
      spec: await specFor(rev.kind, block),
      pagesApply: pages?.apply as never,
      themeSave: theme?.actions?.save as never,
    });
  } catch (e) {
    if (e instanceof RestoreError) return fail(e.message, 422);
    throw e;
  }
  await dispatch(serverModules);
  return json({ ok: true });
}
