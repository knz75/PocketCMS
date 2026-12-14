import { currentAdmin } from "@/core/auth";
import { addUser, deleteUser, listUsers, updateUser } from "@/core/auth/users";
import { fail, guardAdmin, json, readJson } from "../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Сотрудники сайта (только владелец). */
export async function GET() {
  const denied = await guardAdmin();
  if (denied) return denied;
  return json(await listUsers());
}

/** { op: "add" | "update" | "delete", ... } */
export async function POST(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const me = (await currentAdmin())!;
  const b = await readJson(req);
  if (b.op === "add") {
    const r = await addUser(b);
    return json(r, r.ok ? 200 : 422);
  }
  if (b.op === "update") {
    const r = await updateUser(me.id, b);
    return r.ok ? json(r) : fail(r.error!);
  }
  if (b.op === "delete") {
    const r = await deleteUser(me.id, String(b.id ?? ""));
    return r.ok ? json(r) : fail(r.error!);
  }
  return fail("Неизвестная операция");
}
