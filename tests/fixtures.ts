import fs from "node:fs";
import path from "node:path";
import type { BlockSpec } from "@/core/declarative/spec";

/** Готовые блоки из комплекта CMS. */
export const exampleBlock = (name: "works" | "reviews"): BlockSpec =>
  JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "blocks", `${name}.block.json`), "utf8"));

/** Минимальный правильный блок; overrides - что поменять для теста. */
export function spec(overrides: Partial<BlockSpec> = {}): BlockSpec {
  return {
    format: 1,
    id: "services",
    title: "Услуги",
    version: "1.0.0",
    item: { name: "Услуга", plural: "Услуги" },
    fields: [
      { key: "title", label: "Название", type: "text", required: true },
      { key: "price", label: "Цена", type: "number", min: 0, suffix: "zł" },
      { key: "photo", label: "Фото", type: "image" },
      { key: "kind", label: "Вид", type: "select", options: ["Монтаж", "Ремонт"] },
      { key: "note", label: "Заметка", type: "textarea", public: false },
    ],
    title_field: "title",
    image_field: "photo",
    order: "newest",
    site: { path: "uslugi", title: "Услуги", menu: "Услуги", card: ["price"], detail: true },
    ...overrides,
  };
}

/** Копия спецификации с изменённым полем fields[i]. */
export function withField(s: BlockSpec, i: number, patch: Record<string, unknown>): BlockSpec {
  const c = structuredClone(s);
  c.fields[i] = { ...c.fields[i], ...patch } as BlockSpec["fields"][number];
  return c;
}
