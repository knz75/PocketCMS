import { listBlocks, saveDeclarativeBlock, scanManifests } from "@/core/registry";
import { checkSpec, specPaths, specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { fail, guardAdmin, json } from "../../_lib";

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
  const text = await req.text();
  if (text.length > MAX) return fail("Файл блока слишком большой (больше 200 КБ)", 413);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail("Это не файл блока: нужен block.json (текст в формате JSON)");
  }
  const id = (raw as { id?: unknown })?.id;
  const all = await listBlocks();
  const builtIn = [...new Set([...all.filter((b) => b.kind !== "declarative").map((b) => b.id), ...(await scanManifests()).map((m) => m.id)])];
  const takenPaths = all
    .filter((b) => b.kind === "declarative" && b.id !== id)
    .flatMap((b) => (b.spec ? specPaths(b.spec as BlockSpec) : []));
  const knownBlocks = all.filter((b) => b.kind === "declarative").map((b) => b.id);
  const specs = Object.fromEntries(all.filter((b) => b.kind === "declarative" && b.spec).map((b) => [b.id, b.spec as BlockSpec]));
  const res = checkSpec(raw, { takenIds: builtIn, takenPaths, knownBlocks, specs });
  if (!res.ok) return json({ ok: false, errors: res.errors }, 422);
  try {
    const result = await saveDeclarativeBlock(specToManifest(res.spec), res.spec);
    return json({ ok: true, id: res.spec.id, title: res.spec.title, version: res.spec.version, result });
  } catch (e) {
    return fail((e as Error).message, 409);
  }
}
