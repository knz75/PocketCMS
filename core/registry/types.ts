// Общие контракты ядра. Блоки могут импортировать отсюда типы;
// ядро никогда не импортирует код блоков.
import type { ReactNode } from "react";

export type BlockStatus = "inactive" | "active" | "error";

export interface Manifest {
  id: string;
  title: string;
  /** Одна-две фразы для каталога блоков: что даёт блок пользователю */
  description?: string;
  version: string;
  schema?: string;
  master_schema?: string;
  prompt?: string;
  publishes: string[];
  subscribes: string[];
  reads: string[];
  store_slots: string[];
  tables?: string[];
  /** Тип окна в админке: "list_form_master" | "list_form" | "settings" | "none" */
  ui: string;
  /** Блок - тема: даёт рамку сайта (ui/layout.tsx): шапку, меню, подвал, стили. Активна одна тема. */
  theme?: boolean;
  /**
   * У блока есть страницы на сайте (server.route). Число - порядок опроса:
   * меньше - раньше. Первый блок, который узнал адрес, рисует страницу.
   */
  routes?: number;
  /** Без каких блоков этот не работает: при подключении они включаются вместе с ним */
  requires?: string[];
  /** Заглушка: показывается на холсте, не активируется */
  stub?: boolean;
  /** Своя страница настроек в админке (у блоков ядра, например «Оплата») */
  admin_page?: string;
  /**
   * Использует ли блок ИИ ядра. optional - без ИИ работает вручную;
   * required - без подключённого ИИ блок бесполезен. Блок не обращается к провайдерам сам.
   */
  ai?: { optional?: boolean; required?: boolean };
}

export interface BlockRow {
  id: string;
  title: string;
  manifest: Manifest;
  status: BlockStatus;
  config: { canvas_pos?: { x: number; y: number } } & Record<string, unknown>;
  /** code - блок из папки /blocks; declarative - загруженное описание (spec), без кода */
  kind?: "code" | "declarative";
  spec?: unknown;
}

export interface BusEvent {
  id: number;
  type: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface FieldError {
  field: string;
  message: string;
}

export type ApplyResult =
  | { ok: true; id: string; event: { type: string; payload: Record<string, unknown> } }
  | { ok: false; errors: FieldError[] };

/** Серверная часть блока (blocks/<id>/server/index.ts). */
export interface BlockServer {
  master?: (body: unknown) => Promise<unknown>;
  /** ctx.user - сотрудник, который сохраняет (для проверок прав внутри данных, например файлов). */
  apply?: (body: unknown, ctx?: { user?: import("../auth").AuthUser }) => Promise<ApplyResult>;
  /** Именованные действия UI блока: /api/blocks/<id>/action/<name> */
  actions?: Record<string, (body: unknown) => Promise<unknown>>;
  /** Обработчики событий, на которые подписан блок (manifest.subscribes). */
  handlers?: Record<string, (event: BusEvent) => Promise<void>>;
  /** Узнать адрес сайта. path - части адреса ("/about" -> ["about"], главная -> []). */
  route?: (path: string[]) => Promise<RouteMatch | null>;
  /** Пункты меню сайта от блока (тема рисует их в шапке). */
  menu?: () => Promise<MenuItem[]>;
}

// ---- Контракт сайта: блоки дают страницы и пункты меню, тема - рамку ----

export interface RouteMatch {
  /** Заголовок страницы (вкладка браузера) */
  title: string;
  /** Какой серверный ui-компонент блока рисует страницу: ui/<component>.tsx */
  component: string;
  props?: Record<string, unknown>;
}

export interface MenuItem {
  title: string;
  href: string;
  order?: number;
}

export interface SiteInfo {
  name: string;
  /** Язык этой страницы (основной или /en/...) */
  language: string;
  /** Языки сайта для переключателя: эта же страница на каждом языке. Один язык - пусто. */
  languages?: { code: string; name: string; href: string; current: boolean }[];
}

/**
 * Пропсы ui/layout.tsx темы. Содержимое страницы приходит в children.
 * Блоки размечают содержимое общими классами site-*, тема задаёт им вид:
 *   site-h1, site-prose, site-grid, site-card, site-card-img, site-card-body,
 *   site-price, site-muted, site-btn, site-hero, site-gallery.
 */
export interface ThemeLayoutProps {
  site: SiteInfo;
  menu: MenuItem[];
  currentPath: string;
  config: Record<string, unknown>;
  /** ?theme_preview=<id> - показать сайт в другой теме, не сохраняя (предпросмотр в админке) */
  preview: Record<string, string>;
  children: ReactNode;
}

/** Модули блоков, собранные scripts/gen-blocks.mjs. Передаются в ядро снаружи. */
export type ServerModuleMap = Record<
  string,
  {
    server?: () => Promise<{ default: BlockServer }>;
    ui: Record<string, () => Promise<{ default: unknown }>>;
  }
>;

// ---- Контракт окна "list_form_master" (собирает оболочка админки) ----

export interface ListWindowProps {
  blockId: string;
  /** меняется после любых изменений - список перечитывается */
  refreshKey: number;
  selectedId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onChanged: () => void;
}

export interface FormWindowProps {
  blockId: string;
  itemId: string | null;
  /** черновик от мастера; применяется к форме при смене draftVersion */
  draft: unknown | null;
  draftVersion: number;
  onApplied: (id: string) => void;
  onNew: () => void;
  /** Запись изменилась не сохранением формы (например, возврат версии): обновить список, форму не трогать. */
  onChanged?: () => void;
}

export interface MasterWindowProps {
  blockId: string;
  itemId: string | null;
  /** смена sessionKey = новая сессия мастера (itemId -> режим редактирования) */
  sessionKey: number;
  /** смена appliedVersion = форма успешно применена */
  appliedVersion: number;
  onDraft: (draft: unknown) => void;
}
