import { saveUpload, MAX_UPLOAD, mediaUrls } from "@/core/media";
import { NextResponse } from "next/server";
import { fail, guardStaff, json } from "../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Загрузка картинки (владелец или редактор). multipart/form-data, поле file. */
export async function POST(req: Request) {
  const user = await guardStaff(true);
  if (user instanceof NextResponse) return user;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD + 64 * 1024) return fail("Файл больше 8 МБ", 413);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail("Ожидается файл");
  }
  const f = form.get("file");
  if (!(f instanceof File)) return fail("Ожидается файл");
  try {
    return json(await saveUpload(Buffer.from(await f.arrayBuffer()), f.name));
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
