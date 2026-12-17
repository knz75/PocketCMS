import { NextResponse } from "next/server";
import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { activeBlockServer, fail, guardBlock, json, readJson } from "../../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Применение черновика: валидация кодом, запись, событие, доставка подписчикам. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await guardBlock(id, true);
  if (user instanceof NextResponse) return user;
  const server = await activeBlockServer(id);
  if (server instanceof NextResponse) return server;
  if (!server.apply) return fail("У блока нет apply", 404);
  try {
    const res = await server.apply(await readJson(req), { user });
    if (res.ok) await dispatch(serverModules);
    return json(res, res.ok ? 200 : 422);
  } catch (e) {
    console.error("[apply]", e);
    return fail((e as Error).message, 500);
  }
}
