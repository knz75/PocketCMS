"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { __, adminLang } from "@/core/i18n/admin";

interface Item {
  id: number;
  at: string;
  by: string | null;
  changed: string[];
}

const WHO: Record<string, string> = { rule: "правило", mail: "почта", webhook: "вебхук" };

/**
 * «История»: прежние версии записи, страницы, оформления или блока и кнопка «Вернуть».
 * Возврат - обычное сохранение, поэтому его тоже можно отменить отсюда же.
 */
export interface ViewedVersion {
  id: number;
  at: string;
  data: Record<string, unknown>;
}

export default function History({
  kind,
  refId,
  block,
  onRestored,
  onView,
  label,
}: {
  kind: "record" | "page" | "theme" | "block";
  refId: string;
  block?: string;
  onRestored: () => void;
  /** есть - у версий кнопка «Посмотреть»: показать версию (например, в предпросмотре) до возврата */
  onView?: (v: ViewedVersion) => void;
  label?: string;
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Окно поверх всего (колонки формы обрезают вложенное): у кнопки, вниз или вверх - где больше места.
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({});
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (pop.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("scroll", close, true);
    window.addEventListener("resize", () => setOpen(false), { once: true });
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("scroll", close, true);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const q = new URLSearchParams({ kind, ref: refId, ...(block ? { block } : {}) });
  const load = async () => {
    const r = await fetch(`/api/revisions?${q}`).then((x) => x.json()).catch(() => ({ items: [] }));
    setItems(r.items ?? []);
  };
  const toggle = () => {
    const r = btn.current?.getBoundingClientRect();
    if (r && !open) {
      const width = Math.min(340, window.innerWidth - 16);
      // От левого края кнопки, а если не влезает - от правого.
      const left = r.left + width <= window.innerWidth - 8 ? r.left : Math.max(8, r.right - width);
      const below = window.innerHeight - r.bottom;
      setPos(below >= 260 || below >= r.top ? { left, width, top: r.bottom + 6, maxHeight: Math.min(360, below - 16) } : { left, width, bottom: window.innerHeight - r.top + 6, maxHeight: Math.min(360, r.top - 16) });
    }
    setOpen(!open);
    setErr(null);
    if (!open) void load();
  };
  const view = async (it: Item) => {
    setBusy(it.id);
    setErr(null);
    const res = await fetch(`/api/revisions?id=${it.id}`);
    const r = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return setErr(r.error ?? __("Ошибка {0}", { 0: res.status }));
    setOpen(false);
    onView?.({ id: it.id, at: it.at, data: r.data ?? {} });
  };
  const restore = async (it: Item) => {
    // Без подтверждения: возврат сам попадает в историю, его можно отменить тут же.
    setBusy(it.id);
    setErr(null);
    const res = await fetch("/api/revisions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: it.id }) });
    const r = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return setErr(r.error ?? __("Ошибка {0}", { 0: res.status }));
    setOpen(false);
    onRestored();
  };
  return (
    <span className="history">
      <button ref={btn} type="button" className="btn sm" onClick={toggle} aria-expanded={open}>
        {label ?? __("История")}
      </button>
      {open && (
        <div ref={pop} className="history-pop" role="dialog" style={pos}>
          {items === null ? (
            <p className="muted">{__("Загрузка…")}</p>
          ) : !items.length ? (
            <p className="muted">{__("Прежних версий нет")}</p>
          ) : (
            <ul>
              {items.map((it) => (
                <li key={it.id}>
                  <div>
                    <b>{when(it.at)}</b>
                    {it.by ? <span className="muted"> · {WHO[it.by] ? __(WHO[it.by]) : it.by}</span> : null}
                    {it.changed.length > 0 && <div className="muted small">{__("Изменено:")} {it.changed.map((c) => __(c)).join(", ")}</div>}
                  </div>
                  <span className="history-btns">
                    {onView && (
                      <button type="button" className="btn sm" disabled={busy !== null} onClick={() => view(it)}>
                        {__("Посмотреть")}
                      </button>
                    )}
                    <button type="button" className="btn sm" disabled={busy !== null} onClick={() => restore(it)}>
                      {busy === it.id ? "…" : __("Вернуть")}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {err && <div className="err">{err}</div>}
        </div>
      )}
    </span>
  );
}

export const versionTime = (iso: string) => when(iso);
const when = (iso: string) => new Date(iso).toLocaleString(adminLang(), { dateStyle: "short", timeStyle: "short" });
