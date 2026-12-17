import { saveUpload, MAX_UPLOAD, mediaUrls } from "@/core/media";
import { NextResponse } from "next/server";
import { fail, guardStaff, json } from "../_lib";
import { readForm } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Загрузка картинки или звука (владелец или редактор). multipart/form-data, поле file; kind=audio - звук. */
export async function POST(req: Request) {
  const user = await guardStaff(true);
  if (user instanceof NextResponse) return user;
  let form: FormData | null;
  try {
    form = await readForm(req, MAX_UPLOAD + 64 * 1024);
  } catch {
    return fail("Файл больше 8 МБ", 413);
  }
  if (!form) return fail("Ожидается файл");
  const f = form.get("file");
  if (!(f instanceof File)) return fail("Ожидается файл");
  try {
    return json(await saveUpload(Buffer.from(await f.arrayBuffer()), f.name, form.get("kind") === "audio" ? "audio" : "image"));
  } catch (e) {
    return fail((e as Error).message);
  }
}

/** URL картинки по id: /api/media?id=... (для форм админки). */
export async function GET(req: Request) {
  const user = await guardStaff(false);
  if (user instanceof NextResponse) return user;
  const id = new URL(req.url).searchParams.get("id");
  const urls = await mediaUrls([id]);
  return json({ url: id ? (urls[id] ?? null) : null });
}
