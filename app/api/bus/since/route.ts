import { readSince } from "@/core/bus";
import { json } from "../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Публичная подписка витрины: только id и тип событий, без payload. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const after = Math.max(0, Number(u.searchParams.get("after")) || 0);
  const types = (u.searchParams.get("types") ?? "").split(",").filter((t) => /^[a-z0-9_.-]{1,64}$/.test(t)).slice(0, 20);
  try {
    return json(await readSince(after, types));
  } catch {
    return json([]);
  }
}
