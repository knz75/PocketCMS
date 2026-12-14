import { llmOp } from "@/core/llm/ops";
import { guardAdmin, json, readJson } from "../../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Подключение ИИ из админки: get / models / test / save. */
export async function POST(req: Request, ctx: { params: Promise<{ op: string }> }) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const { op } = await ctx.params;
  const r = await llmOp(op, await readJson(req));
  return json(r.data, r.status);
}
