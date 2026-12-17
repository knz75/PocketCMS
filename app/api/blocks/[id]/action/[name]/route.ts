import { NextResponse } from "next/server";
import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { activeBlockServer, fail, guardBlock, json, READ_ACTIONS, readJson } from "../../../../_lib";
import { JSON_MAX_ATTACH } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Именованное действие UI блока (список, снять с публикации, удалить…). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string; name: string }> }) {
  const { id, name } = await ctx.params;
  const user = await guardBlock(id, !READ_ACTIONS.has(name));
  if (user instanceof NextResponse) return user;
  const server = await activeBlockServer(id);
  if (server instanceof NextResponse) return server;
  const fn = server.actions && Object.hasOwn(server.actions, name) ? server.actions[name] : undefined;
  if (!fn) return fail("Неизвестное действие", 404);
  try {
    const out = await fn(await readJson(req, JSON_MAX_ATTACH));
    await dispatch(serverModules);
    return json(out ?? { ok: true });
  } catch (e) {
    return fail((e as Error).message, 400);
  }
}
