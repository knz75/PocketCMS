import { NextResponse } from "next/server";
import { FileError, fileInfos, MAX_FILE, saveFile, staffCanSeeFile } from "@/core/files";
import { fail, guardStaff, json } from "../_lib";
import { BodyTooLarge, readForm } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Загрузка файла сотрудником: multipart/form-data, поле file. */
export async function POST(req: Request) {
  const user = await guardStaff(true);
  if (user instanceof NextResponse) return user;
  const form = await readForm(req, MAX_FILE + 64 * 1024).catch((e) => (e instanceof BodyTooLarge ? "big" : null));
  if (form === "big") return fail("Файл больше 10 МБ", 413);
  const f = form?.get("file");
  if (!(f instanceof File)) return fail("Ожидается файл");
  try {
    return json(await saveFile(Buffer.from(await f.arrayBuffer()), f.name, "admin", user.id));
  } catch (e) {
    if (e instanceof FileError) return fail(e.message);
    throw e;
  }
}

/** Имя и размер файлов: /api/files?id=...&id=... */
export async function GET(req: Request) {
  const user = await guardStaff(false);
  if (user instanceof NextResponse) return user;
  // Только файлы, которые этот сотрудник может открыть: имена чужих файлов тоже не показываем.
  const ids = new URL(req.url).searchParams.getAll("id").slice(0, 100);
  const visible = [];
  for (const id of ids) if (await staffCanSeeFile(user, id)) visible.push(id);
  return json(await fileInfos(visible));
}
