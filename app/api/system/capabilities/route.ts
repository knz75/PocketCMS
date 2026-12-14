import { currentCapabilities } from "@/core/capabilities";
import { NextResponse } from "next/server";
import { guardStaff, json } from "../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Справочник: что умеет CMS сейчас и чего не умеет (тот же, что получают ИИ-помощники). */
export async function GET() {
  const u = await guardStaff(false);
  if (u instanceof NextResponse) return u;
  return json(await currentCapabilities());
}
