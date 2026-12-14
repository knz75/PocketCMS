import { removeDeclarativeBlock } from "@/core/registry";
import { fail, guardAdmin, json } from "../../../_lib";

export const runtime = "nodejs";

/** Удалить загруженный блок вместе с его записями. Встроенные блоки только выключаются. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const { id } = await ctx.params;
  try {
    return json({ ok: true, removed_records: await removeDeclarativeBlock(id) });
  } catch (e) {
    return fail((e as Error).message, 409);
  }
}
