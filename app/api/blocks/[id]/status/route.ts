import { setBlockStatus } from "@/core/registry";
import { fail, guardAdmin, json, readJson } from "../../../_lib";

export const runtime = "nodejs";

/** Включить / выключить блок. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const { id } = await ctx.params;
  const { status } = await readJson(req);
  if (status !== "active" && status !== "inactive") return fail("bad status");
  try {
    const changed = await setBlockStatus(id, status);
    return json({ ok: true, changed });
  } catch (e) {
    return fail((e as Error).message, 409);
  }
}
