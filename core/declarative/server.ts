import "server-only";
import { llmEnabled } from "../llm";
import { mediaUrls } from "../media";
import type { BlockRow, BlockServer, MenuItem, RouteMatch } from "../registry/types";
import { declarativeMaster } from "./master";
import { computeTotals, lowWarnings, deleteRecord, getRecord, getRecordBySlug, listRecords, refOptions, refUsage, resolveRefs, saveRecord, setRecordStage, setRecordStatus, stageCounts } from "./records";
import type { BlockSpec } from "./spec";
import { trRecords, trSpec } from "../translate";

/** Описание блока из строки реестра (уже проверено при установке). */
export const specOf = (b: BlockRow): BlockSpec | null => (b.kind === "declarative" && b.spec ? (b.spec as BlockSpec) : null);

/**
 * Серверная часть загруженного блока - её строит ядро по описанию.
 * Контракт тот же, что у встроенных блоков (BlockServer), поэтому API, сайт и
 * холст работают с ними одинаково.
 */
export function declarativeServer(s: BlockSpec): BlockServer {
  // Сайт (route, menu) берёт подписи на языке страницы; остальное (админка) - оригинал.
  const s0 = s;
  const str = (b: unknown, k: string) => String((b as Record<string, unknown>)?.[k] ?? "");
  return {
    apply: (body, ctx) => saveRecord(s, (body ?? {}) as Record<string, unknown>, { actor: ctx?.user }),
    master: (body) => declarativeMaster(s, body),
    actions: {
      /** Описание для админки: поля формы, подписи. */
      spec: async () => ({ spec: s, ai: !!s.ai && (await llmEnabled()) }),
      list: async (b) => {
        const stage = str(b, "stage") || undefined;
        const rows = await listRecords(s, { stage });
        const urls = s.image_field ? await mediaUrls(rows.map((r) => r.data[s.image_field!] as string | null)) : {};
        const refs = await resolveRefs(s, rows.map((r) => r.data));
        const refFields = s.fields.filter((f) => f.type === "ref");
        return rows.map((r) => ({
          id: r.id,
          title: String(r.data[s.title_field] ?? ""),
          status: r.status,
          stage: r.stage,
          slug: r.slug,
          image: s.image_field ? (urls[String(r.data[s.image_field])] ?? null) : null,
          // Связанные записи одной строкой: "Иванов Пётр"
          refs: refFields.map((f) => refs[String(r.data[f.key])]?.title).filter(Boolean).join(" · "),
          warn: lowWarnings(s, r.data),
        }));
      },
      /** Сколько записей в каждом статусе. */
      counts: async () => (s.statuses ? stageCounts(s) : {}),
      /** Сменить статус записи. */
      stage: async (b) => setRecordStage(s, str(b, "id"), str(b, "stage")),
      /** Варианты для поля-связи: записи связанного блока. */
      ref_options: async (b) => refOptions(s, str(b, "field")),
      /** Итоги записи (сумма, количество по связанным). */
      totals: async (b) => computeTotals(s, str(b, "id")),
      /** Записи других блоков, которые ссылаются на эту. */
      backlinks: async (b) => refUsage(s, str(b, "id")),
      get: async (b) => {
        const r = await getRecord(s, str(b, "id"));
        if (!r) throw new Error("Запись не найдена");
        return r;
      },
      delete: async (b) => deleteRecord(s, str(b, "id")),
      status: async (b) => ({ ok: await setRecordStatus(s, str(b, "id"), str(b, "status") === "draft" ? "draft" : "published") }),
      /** Показ на сайте по расписанию: когда опубликовать и когда снять. */
      schedule_get: async (b) => {
        const { pendingJobs } = await import("../scheduler");
        const jobs = await pendingJobs(`rec:${s.id}:${str(b, "id")}:`);
        const at = (k: string) => jobs.find((j) => j.kind === k)?.run_at ?? null;
        return { publish_at: at("record.publish"), unpublish_at: at("record.unpublish") };
      },
      schedule_set: async (b) => {
        const id = str(b, "id");
        if (!(await getRecord(s, id))) throw new Error("Запись не найдена");
        const { schedule, cancelJob } = await import("../scheduler");
        const errors: { field: string; message: string }[] = [];
        for (const [field, kind] of [["publish_at", "record.publish"], ["unpublish_at", "record.unpublish"]] as const) {
          const key = `rec:${s.id}:${id}:${kind}`;
          const raw = (b as Record<string, unknown>)?.[field];
          if (!raw) {
            await cancelJob(key);
            continue;
          }
          const t = new Date(String(raw));
          if (!Number.isFinite(t.getTime())) errors.push({ field, message: "Неверная дата" });
          else if (t.getTime() < Date.now() - 60_000) errors.push({ field, message: "Это время уже прошло" });
          else if (t.getTime() > Date.now() + 2 * 366 * 86400_000) errors.push({ field, message: "Не дальше двух лет" });
          else await schedule(kind, t, { block: s.id, id }, key);
        }
        return errors.length ? { ok: false, errors } : { ok: true };
      },
    },
    route: async (path): Promise<RouteMatch | null> => {
      const s = await trSpec(s0);
      if (s.form?.path && path.length === 1 && path[0] === s.form.path) return { title: s.form.title, component: "decl-form", props: { blockId: s.id } };
      if (!s.site || path[0] !== s.site.path) return null;
      if (path.length === 1) return { title: s.site.title, component: "decl-list", props: { blockId: s.id } };
      if (path.length === 2 && s.site.detail) {
        const r0 = await getRecordBySlug(s, path[1]);
        const [r] = r0 ? await trRecords(s, [r0]) : [];
        if (r) return { title: String(r.data[s.title_field] ?? s.item.name), component: "decl-item", props: { blockId: s.id, id: r.id } };
      }
      return null;
    },
    menu: async (): Promise<MenuItem[]> => {
      const s = await trSpec(s0);
      return [
      ...(s.site?.menu ? [{ title: s.site.menu, href: `/${s.site.path}`, order: s.site.menu_order ?? 30 }] : []),
      ...(s.form?.menu && s.form.path ? [{ title: s.form.menu, href: `/${s.form.path}`, order: (s.site?.menu_order ?? 30) + 1 }] : []),
      ];
    },
  };
}
