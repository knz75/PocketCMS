import "server-only";
import { listBlocks, scanManifests } from "../registry";
import { checkSpec, specPaths, type BlockSpec } from "./spec";

/** Проверить описание блока перед записью: те же правила для загрузки файла и для возврата версии. */
export async function checkUpload(raw: unknown) {
  const id = (raw as { id?: unknown })?.id;
  const all = await listBlocks();
  const builtIn = [...new Set([...all.filter((b) => b.kind !== "declarative").map((b) => b.id), ...(await scanManifests()).map((m) => m.id)])];
  const takenPaths = all.filter((b) => b.kind === "declarative" && b.id !== id).flatMap((b) => (b.spec ? specPaths(b.spec as BlockSpec) : []));
  const knownBlocks = all.filter((b) => b.kind === "declarative").map((b) => b.id);
  const specs = Object.fromEntries(all.filter((b) => b.kind === "declarative" && b.spec).map((b) => [b.id, b.spec as BlockSpec]));
  return checkSpec(raw, { takenIds: builtIn, takenPaths, knownBlocks, specs });
}
