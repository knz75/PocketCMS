import { NextResponse } from "next/server";
import { FileError, fileInfos, MAX_FILE, saveFile } from "@/core/files";
import { fail, guardStaff, json } from "../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Загрузка файла сотрудником: multipart/form-data, поле file. */
export async function POST(req: Request) {
  const user = await guardStaff(true);
  if (user instanceof NextResponse) return user;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_FILE + 64 * 1024) return fail("Файл больше 10 МБ", 413);
  const f = (await req.formData().catch(() => null))?.get("file");
  if (!(f instanceof File)) return fail("Ожидается файл");
  try {
    return json(await saveFile(Buffer.from(await f.arrayBuffer()), f.name, "admin"));
  } catch (e) {
    if (e instanceof FileError) return fail(e.message);
    throw e;
  }
}

/** Имя и размер файлов: /api/files?id=...&id=... */
export async function GET(req: Request) {
  const user = await guardStaff(false);
  if (user instanceof NextResponse) return user;
  return json(await fileInfos(new URL(req.url).searchParams.getAll("id")));
}
