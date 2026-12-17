import { NextResponse } from "next/server";
import { __ } from "@/core/i18n/admin";
import { serverAdminLang } from "@/core/i18n/server";
import { activeBlockServer, fail, guardBlock, json, readJson } from "../../../_lib";
import { JSON_MAX_ATTACH } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Диалог мастера блока: session_id + сообщение. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await guardBlock(id, true);
  if (user instanceof NextResponse) return user;
  const server = await activeBlockServer(id);
  if (server instanceof NextResponse) return server;
  if (!server.master) return fail("У блока нет мастера", 404);
  try {
    const r = (await server.master(await readJson(req, JSON_MAX_ATTACH))) as { reply?: { say?: unknown } };
    // Служебные фразы мастера - на языке админки (ответы самой модели остаются как есть).
    if ((await serverAdminLang()) !== "ru" && r?.reply && typeof r.reply.say === "string") r.reply = { ...r.reply, say: __(r.reply.say) };
    return json(r);
  } catch (e) {
    console.error("[master]", e);
    return fail((e as Error).message, 500);
  }
}
