import { setBlockConfig } from "@/core/registry";
import { fail, guardAdmin, json, readJson } from "../../../_lib";

export const runtime = "nodejs";

/** Позиция кубика на холсте -> blocks.config.canvas_pos */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const { id } = await ctx.params;
  const b = await readJson(req);
  const x = Number(b.x), y = Number(b.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return fail("bad position");
  try {
    await setBlockConfig(id, { canvas_pos: { x: Math.round(x), y: Math.round(y) } });
    return json({ ok: true });
  } catch (e) {
    return fail((e as Error).message, 404);
  }
}
