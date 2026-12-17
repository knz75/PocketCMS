import { saveDeclarativeBlock } from "@/core/registry";
import { specToManifest } from "@/core/declarative/spec";
import { checkUpload } from "@/core/declarative/upload";
import { fail, guardAdmin, json } from "../../_lib";
import { readText } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX = 200 * 1024;

/**
 * Загрузить блок: описание block.json. Кода в нём нет - ядро проверяет описание
 * и само строит хранилище, админку и страницы. Тот же id - обновление описания.
 */
export async function POST(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const text = await readText(req, MAX).catch(() => null);
  if (text === null) return fail("Файл блока слишком большой (больше 200 КБ)", 413);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail("Это не файл блока: нужен block.json (текст в формате JSON)");
  }
  const res = await checkUpload(raw);
  if (!res.ok) return json({ ok: false, errors: res.errors }, 422);
  try {
    const result = await saveDeclarativeBlock(specToManifest(res.spec), res.spec);
    return json({ ok: true, id: res.spec.id, title: res.spec.title, version: res.spec.version, result });
  } catch (e) {
    return fail((e as Error).message, 409);
  }
}
