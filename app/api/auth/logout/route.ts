import { signOut } from "@/core/auth";
import { json } from "../../_lib";

export const runtime = "nodejs";

export async function POST() {
  await signOut();
  return json({ ok: true });
}
