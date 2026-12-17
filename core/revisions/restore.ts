import "server-only";
import { sql } from "../db/pg";
import { getBlock, saveDeclarativeBlock } from "../registry";
import { getRecord, saveRecord } from "../declarative/records";
import { specToManifest, type BlockSpec } from "../declarative/spec";
import { checkUpload } from "../declarative/upload";
import { changedKeys, getRevision, listRevisions, sameData, type RevKind, type Revision } from "./index";

/** Текущее состояние объекта - чтобы показать, что изменилось после каждой версии. */
async function current(kind: RevKind, ref: string, spec: BlockSpec | null): Promise<Record<string, unknown> | null> {
  if (kind === "record") {
    const r = spec ? await getRecord(spec, ref) : null;
    return r ? { block: spec!.id, data: r.data, stage: r.stage, status: r.status, sort: r.sort } : null;
  }
  if (kind === "page") {
    const [p] = await sql()`select title, slug, body, image_id, is_home, in_menu, sort, status, sections from pages where id::text = ${ref}`;
    return (p as Record<string, unknown>) ?? null;
  }
  const b = await getBlock(ref);
  if (kind === "theme") return (b?.config as Record<string, unknown>) ?? null;
  return (b?.spec as Record<string, unknown>) ?? null;
}

const PAGE: Record<string, string> = { title: "Название", slug: "Адрес", body: "Текст", image_id: "Картинка", is_home: "Главная", in_menu: "Меню", sort: "Порядок", status: "Публикация", sections: "Секции" };
const THEME: Record<string, string> = { theme: "Стиль", tokens: "Цвета и шрифты", logo: "Логотип", footer: "Подвал", announcement: "Объявление", contact_header: "Кнопки связи", contact_float: "Кнопки связи" };
const BLOCK: Record<string, string> = { title: "Название", description: "Описание", item: "Название записи", fields: "Поля", statuses: "Статусы", form: "Форма", site: "Страница на сайте", totals: "Итоги", ai: "ИИ-помощник", order: "Порядок", version: "" };

/** Что изменилось - словами (названия полей блока, а не ключи). */
function labels(kind: RevKind, before: Record<string, unknown>, after: Record<string, unknown> | null, spec: BlockSpec | null): string[] {
  if (kind === "record") {
    const d = changedKeys(before.data as Record<string, unknown>, (after?.data ?? {}) as Record<string, unknown>).map((k) => spec?.fields.find((f) => f.key === k)?.label ?? k);
    if (!same(before.stage, after?.stage)) d.push("Статус");
    if (!same(before.status, after?.status)) d.push("Видимость на сайте");
    return d;
  }
  const keys = changedKeys(before, after);
  if (kind === "page") return keys.map((k) => PAGE[k] ?? k);
  if (kind === "block") return keys.map((k) => BLOCK[k] ?? k).filter(Boolean);
  return [...new Set(keys.map((k) => THEME[k] ?? "Настройки"))];
}
const same = sameData;

export interface RevisionItem {
  id: number;
  at: string;
  by: string | null;
  changed: string[];
}

/** Список версий: когда изменили, кто и что поменялось после этой версии. */
export async function revisionItems(kind: RevKind, ref: string, spec: BlockSpec | null): Promise<RevisionItem[]> {
  const list = await listRevisions(kind, ref);
  let next = await current(kind, ref, spec);
  const out: RevisionItem[] = [];
  for (const r of list) {
    out.push({ id: r.id, at: r.created_at, by: r.by_whom, changed: labels(kind, r.data, next, spec) });
    next = r.data;
  }
  return out;
}

export class RestoreError extends Error {}

const bump = (v: string) => {
  const [a, b] = String(v || "1.0.0").split(".").map(Number);
  return `${a || 1}.${(b || 0) + 1}.0`;
};

/**
 * Вернуть версию. Это обычное сохранение - с проверками ядра; текущее состояние перед этим
 * само уходит в версии. pagesApply / themeSave - сохранение встроенных блоков (передаёт вызывающий).
 */
export async function restoreRevision(
  rev: Revision,
  ctx: { spec?: BlockSpec | null; pagesApply?: (body: unknown) => Promise<{ ok: boolean; errors?: { message: string }[] }>; themeSave?: (body: unknown) => Promise<unknown> }
): Promise<void> {
  const d = rev.data;
  if (rev.kind === "record") {
    const spec = ctx.spec;
    if (!spec || d.block !== spec.id) throw new RestoreError("Блок не найден");
    if (!(await getRecord(spec, rev.ref))) throw new RestoreError("Запись удалена");
    const r = await saveRecord(spec, { id: rev.ref, data: d.data, status: d.status, stage: d.stage, sort: d.sort });
    if (!r.ok) throw new RestoreError(r.errors.map((e) => e.message).join("; "));
    return;
  }
  if (rev.kind === "page") {
    if (!ctx.pagesApply) throw new RestoreError("Страницы недоступны");
    const r = await ctx.pagesApply({ draft: { ...d, id: rev.ref } });
    if (!r.ok) throw new RestoreError((r.errors ?? []).map((e) => e.message).join("; ") || "Не удалось вернуть");
    return;
  }
  if (rev.kind === "theme") {
    if (!ctx.themeSave) throw new RestoreError("Оформление недоступно");
    await ctx.themeSave(d);
    return;
  }
  // Описание блока: версия номером выше текущей, иначе проверки сочтут его старым.
  const cur = await getBlock(rev.ref);
  if (!cur || cur.kind !== "declarative") throw new RestoreError("Блок не найден");
  const res = await checkUpload({ ...d, version: bump(String((cur.spec as BlockSpec | null)?.version ?? d.version ?? "1.0.0")) });
  if (!res.ok) throw new RestoreError(res.errors.map((e) => e.message).join("; "));
  await saveDeclarativeBlock(specToManifest(res.spec), res.spec);
}

export { getRevision };
