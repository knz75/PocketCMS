// Слоты витрины. В MVP один слот "main".
import type { BlockRow } from "../registry/types";

export const SLOTS = ["main"] as const;
export type SlotName = (typeof SLOTS)[number];

/** Активные блоки, которые рендерят себя в слот (manifest.store_slots). */
export function blocksForSlot(blocks: BlockRow[], slot: string): BlockRow[] {
  return blocks.filter((b) => b.status === "active" && (b.manifest.store_slots ?? []).includes(slot));
}

/** События, на которые подписаны блоки слота: по ним витрина обновляется на клиенте. */
export function slotSubscriptions(blocks: BlockRow[], slot: string): string[] {
  return [...new Set(blocksForSlot(blocks, slot).flatMap((b) => b.manifest.subscribes ?? []))];
}
