import "server-only";
import { serverModules } from "@/blocks/_generated/server";
import { declarativeServer, specOf } from "@/core/declarative/server";
import { DeclFormPage, DeclItem, DeclList } from "@/core/declarative/site";
import type { BlockRow, BlockServer } from "@/core/registry/types";

/**
 * Единая точка: серверная часть и страницы блока. Встроенные блоки - из папки /blocks
 * (собраны при сборке), загруженные - строятся ядром по описанию. Остальной код
 * не различает их.
 */
export async function serverFor(block: BlockRow): Promise<BlockServer | null> {
  const spec = specOf(block);
  if (spec) return declarativeServer(spec);
  if (block.kind === "declarative") return null;
  const loader = serverModules[block.id]?.server;
  return loader ? (await loader()).default : null;
}

type Comp = (props: Record<string, unknown>) => Promise<React.ReactNode> | React.ReactNode;
const DECL_UI: Record<string, Comp> = {
  "decl-list": DeclList as unknown as Comp,
  "decl-item": DeclItem as unknown as Comp,
  "decl-form": DeclFormPage as unknown as Comp,
};

export async function uiFor(block: BlockRow, name: string): Promise<Comp | null> {
  if (block.kind === "declarative") return DECL_UI[name] ?? null;
  const loader = serverModules[block.id]?.ui[name];
  return loader ? ((await loader()).default as Comp) : null;
}
