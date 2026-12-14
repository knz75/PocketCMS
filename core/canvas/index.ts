// Граф холста строится только из реестра blocks и манифестов.
// Чистая функция: без БД, без React - результат отдаётся клиенту.
import type { BlockRow, BlockStatus } from "../registry/types";

export interface CanvasNode {
  id: string;
  title: string;
  status: BlockStatus;
  stub: boolean;
  ui: string;
  publishes: string[];
  subscribes: string[];
  position: { x: number; y: number };
  autoPlaced: boolean;
  /** Блок умеет работать с ИИ (manifest.ai) */
  ai: boolean;
  /** Загруженный блок (описание без кода): окно строит ядро */
  declarative: boolean;
  /** Заполняет оболочка: ИИ не подключён, блок работает вручную */
  aiOff?: boolean;
  /** Страница настроек блока в админке */
  admin_page?: string;
}

export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
  event: string;
  sourceHandle: string;
  targetHandle: string;
}

export const COL_W = 320;
export const ROW_H = 170;

export const outHandle = (event: string) => `out:${event}`;
export const inHandle = (event: string) => `in:${event}`;

/** Стрелка A -> B на каждое событие, которое A публикует, а B слушает. */
export function buildEdges(blocks: BlockRow[]): CanvasEdge[] {
  const edges: CanvasEdge[] = [];
  for (const a of blocks) {
    for (const ev of a.manifest.publishes ?? []) {
      for (const b of blocks) {
        if (a.id === b.id || !(b.manifest.subscribes ?? []).includes(ev)) continue;
        edges.push({
          id: `${a.id}->${b.id}:${ev}`,
          source: a.id,
          target: b.id,
          event: ev,
          sourceHandle: outHandle(ev),
          targetHandle: inHandle(ev),
        });
      }
    }
  }
  return edges;
}

/**
 * Авто-раскладка: колонка = глубина в графе событий (издатели слева,
 * подписчики справа). Блоки без связей - в первой колонке.
 */
export function autoLayout(blocks: BlockRow[], edges: CanvasEdge[]): Map<string, { x: number; y: number }> {
  const depth = new Map<string, number>(blocks.map((b) => [b.id, 0]));
  for (let i = 0; i < blocks.length; i++) {
    let changed = false;
    for (const e of edges) {
      const d = (depth.get(e.source) ?? 0) + 1;
      if (d > (depth.get(e.target) ?? 0) && d < blocks.length) {
        depth.set(e.target, d);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const rows = new Map<number, number>();
  const pos = new Map<string, { x: number; y: number }>();
  for (const b of [...blocks].sort((x, y) => x.id.localeCompare(y.id))) {
    const col = depth.get(b.id) ?? 0;
    const row = rows.get(col) ?? 0;
    rows.set(col, row + 1);
    pos.set(b.id, { x: 40 + col * COL_W, y: 40 + row * ROW_H });
  }
  return pos;
}

export function buildCanvas(blocks: BlockRow[]): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const edges = buildEdges(blocks);
  const auto = autoLayout(blocks, edges);
  const nodes = blocks.map((b) => {
    const saved = b.config?.canvas_pos;
    return {
      id: b.id,
      title: b.title,
      status: b.status,
      stub: !!b.manifest.stub,
      ui: b.manifest.ui,
      publishes: b.manifest.publishes ?? [],
      subscribes: b.manifest.subscribes ?? [],
      position: saved ?? auto.get(b.id)!,
      autoPlaced: !saved,
      ai: !!(b.manifest.ai?.optional || b.manifest.ai?.required),
      declarative: b.kind === "declarative",
      ...(b.manifest.admin_page ? { admin_page: b.manifest.admin_page } : {}),
    };
  });
  return { nodes, edges };
}
