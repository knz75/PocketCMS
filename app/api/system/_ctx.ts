import { listBlocks, scanManifests } from "@/core/registry";
import type { BlockSpec } from "@/core/declarative/spec";
import type { DesignContext } from "@/core/declarative/designer";

/** Что уже есть в CMS: занятые id и установленные загруженные блоки. */
export async function designContext(): Promise<DesignContext> {
  const all = await listBlocks();
  return {
    takenIds: [...new Set([...all.map((b) => b.id), ...(await scanManifests()).map((m) => m.id)])],
    installed: all.filter((b) => b.kind === "declarative" && b.spec).map((b) => b.spec as BlockSpec),
  };
}
