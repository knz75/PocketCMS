"use client";
import { __ } from "@/core/i18n/admin";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FieldError, FormWindowProps } from "@/core/registry/types";
import LivePreview from "@/core/ui/live-preview";
import History, { versionTime, type ViewedVersion } from "@/core/ui/history";
import { useUnsaved } from "@/core/ui/unsaved";
import type { Section, SectionType } from "@/core/sections";
import { pagesAct } from "./list";
import PageAi from "../page-ai";
import { SectionPicker, SectionSettings, newSection, sectionCaption, useSectionBlocks, useSiteLinks } from "../sections-editor";

interface Page {
  id: string | null;
  title: string;
  slug: string;
  body: string;
  image_id: string | null;
  is_home: boolean;
  in_menu: boolean;
  sort: number;
  status: "draft" | "published";
  sections: Section[];
}

const EMPTY: Page = { id: null, title: "", slug: "", body: "", image_id: null, is_home: false, in_menu: true, sort: 100, status: "published", sections: [] };

/** Старые страницы (текст и картинка вверху) превращаются в первую секцию «Текст» - логика одна. */
function fromDb(x: Page): Page {
  const sections = x.sections ?? [];
  if (!x.body?.trim() && !x.image_id) return { ...x, sections };
  return { ...x, body: "", image_id: null, sections: [{ type: "text", text: x.body, image_id: x.image_id, variant: "normal" }, ...sections] };
}

/**
 * Редактор страницы как в конструкторах сайтов: слева секции и их настройки,
 * справа живая страница. Клик по секции в предпросмотре открывает её настройки.
 */
export default function PageForm({ itemId, onApplied, onNew, onChanged }: FormWindowProps) {
  const [p, setP] = useState<Page>(EMPTY);
  const [saved, setSaved] = useState<string>(JSON.stringify(EMPTY));
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [picker, setPicker] = useState<number | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showAi, setShowAi] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const token = useRef<string | undefined>(undefined);
  const frame = useRef<HTMLIFrameElement>(null);
  const [blocks, reloadBlocks] = useSectionBlocks();
  const links = useSiteLinks();
  const [sw, setSw] = useState<Record<string, string>>({});

  const current = useRef<string | null>(null);
  current.current = p.id;
  const [reload, setReload] = useState(0);
  const lastReload = useRef(0);
  const restored = useRef(false);
  const afterReload = useRef<string | null>(null);
  // Прежняя версия из «Истории», показанная в предпросмотре до возврата.
  const [viewing, setViewing] = useState<ViewedVersion | null>(null);
  useEffect(() => {
    // Только что сохранённая страница уже открыта - не перечитываем (остаются выбранная секция и сообщение).
    // После «Вернуть» из истории - перечитываем.
    if (itemId && itemId === current.current && reload === lastReload.current) return;
    lastReload.current = reload;
    setErrors([]);
    setNote(restored.current ? { ok: true, text: __("Версия возвращена.") } : afterReload.current ? { ok: true, text: afterReload.current } : null);
    restored.current = false;
    afterReload.current = null;
    setViewing(null);
    setSel(null);
    setPicker(null);
    if (!itemId) {
      const fresh = { ...EMPTY, sections: [newSection("hero"), newSection("text")] };
      setP(fresh);
      setSaved(JSON.stringify(EMPTY));
      setShowSettings(true);
    } else
      pagesAct<Page>("get", { id: itemId })
        .then((x) => {
          setP(fromDb(x));
          setSaved(JSON.stringify(x.body?.trim() || x.image_id ? null : fromDb(x)));
          setShowSettings(false);
        })
        .catch((e) => setNote({ ok: false, text: e.message }));
  }, [itemId, reload]);

  // Черновик (или открытая из «Истории» версия) -> предпросмотр.
  useEffect(() => {
    const draft = viewing ? fromDb({ ...EMPTY, ...(viewing.data as Partial<Page>), id: p.id }) : p;
    const id = setTimeout(() => {
      pagesAct<{ token: string }>("preview", { draft, token: token.current })
        .then((r) => {
          token.current = r.token;
          setUrl(`/admin-preview/page/${r.token}?v=${Date.now()}`);
        })
        .catch(() => {});
    }, 450);
    return () => clearTimeout(id);
  }, [p, viewing]);

  // Выбранная секция подсвечивается в предпросмотре (и после его перезагрузки).
  const highlight = useCallback(
    (scroll: boolean) => frame.current?.contentWindow?.postMessage({ cmsSelect: sel ?? -1, scroll }, "*"),
    [sel]
  );
  useEffect(() => highlight(true), [sel, highlight]);
  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    const h = () => {
      highlight(false);
      // Образцы цветов секций - настоящие цвета темы сайта.
      try {
        const th = f.contentDocument?.querySelector(".th");
        if (th) {
          const cs = getComputedStyle(th);
          setSw(Object.fromEntries(["bg", "alt", "accent", "dark"].map((k) => [`--sw-${k}`, cs.getPropertyValue(`--${k}`).trim()])));
        }
      } catch {}
    };
    f.addEventListener("load", h);
    return () => f.removeEventListener("load", h);
  }, [highlight, url]);

  const dirty = JSON.stringify(p) !== saved;
  useUnsaved(!!p.id && dirty);

  /** Бросить несохранённое: страница как на сайте. */
  function discard() {
    if (!confirm(__("Отменить несохранённые изменения?"))) return;
    afterReload.current = __("Изменения отменены.");
    setReload((n) => n + 1);
  }

  const restoredDone = () => ((restored.current = true), setReload((n) => n + 1), onChanged?.());
  /** «Вернуть эту версию» из плашки над предпросмотром. */
  async function restoreViewed() {
    if (!viewing) return;
    if (dirty && !confirm(__("Несохранённые изменения пропадут. Вернуть эту версию?"))) return;
    setBusy(true);
    const res = await fetch("/api/revisions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: viewing.id }) });
    const r = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setNote({ ok: false, text: r.error ?? __("Ошибка {0}", { 0: res.status }) });
    restoredDone();
  }
  const set = <K extends keyof Page>(k: K, v: Page[K]) => setP((x) => ({ ...x, [k]: v }));
  const setSections = (f: (s: Section[]) => Section[]) => setP((x) => ({ ...x, sections: f(x.sections) }));
  const err = (f: string) => errors.find((e) => e.field === f)?.message;

  function add(at: number, type: SectionType) {
    setSections((s) => [...s.slice(0, at), newSection(type), ...s.slice(at)]);
    setPicker(null);
    setSel(at);
  }
  function move(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= p.sections.length) return;
    setSections((s) => {
      const n = [...s];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
    setSel(j);
  }

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/blocks/pages/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ draft: p }),
      });
      const r = await res.json();
      if (!r.ok) {
        setErrors(r.errors ?? [{ field: "_", message: r.error ?? __("Ошибка") }]);
        if ((r.errors ?? []).some((e: FieldError) => ["title", "slug"].includes(e.field))) setShowSettings(true);
        return;
      }
      setErrors([]);
      setSaved(JSON.stringify({ ...p, id: r.id }));
      setP((x) => ({ ...x, id: r.id }));
      const samples = p.sections.filter((x) => x.sample).length;
      setNote({
        ok: true,
        text: samples
          ? __("Сохранено. Секций с текстом-примером: {0} (помечены «пример») - замените текст, иначе посетители увидят заготовку.", { 0: samples })
          : __("Сохранено - страница уже на сайте."),
      });
      onApplied(r.id);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!p.id || !confirm(__("Удалить страницу «{0}»?", { 0: p.title }))) return;
    await pagesAct("delete", { id: p.id });
    onApplied(p.id);
    onNew();
  }

  const secErrors = errors.filter((e) => e.field === "sections");
  const pageUrl = p.is_home ? "/" : `/${p.slug}`;

  return (
    <div className="page-ed" style={sw as React.CSSProperties}>
      <div className="page-ed-side">
        <div className="page-ed-top">
          <input className={`page-title-in ${err("title") ? "bad" : ""}`} value={p.title} onChange={(e) => set("title", e.target.value)} placeholder={__("Название страницы")} />
          <button type="button" className={`btn sm ${showAi ? "on" : ""}`} onClick={() => setShowAi(!showAi)}>
            {__("✦ ИИ")}
          </button>
          <button type="button" className={`btn sm ${showSettings ? "on" : ""}`} onClick={() => setShowSettings(!showSettings)}>
            {__("⚙ Настройки")}
          </button>
        </div>
        {err("title") && <div className="err small">{err("title")}</div>}
        {showSettings && (
          <div className="page-settings">
            {!p.is_home && (
              <label className={`field ${err("slug") ? "has-err" : ""}`}>
                <span>{__("Адрес страницы (пусто - из названия)")}</span>
                <div className="slug-in">
                  <i>/</i>
                  <input value={p.slug} onChange={(e) => set("slug", e.target.value)} placeholder="sozdastsya-iz-nazvaniya" />
                </div>
                {err("slug") && <em>{err("slug")}</em>}
              </label>
            )}
            <label className="check">
              <input type="checkbox" checked={p.is_home} onChange={(e) => set("is_home", e.target.checked)} />{" "}{__("Главная страница сайта")}
            </label>
            <label className="check">
              <input type="checkbox" checked={p.in_menu} onChange={(e) => set("in_menu", e.target.checked)} />{" "}{__("Показывать в меню")}
            </label>
            <label className="check">
              <input type="checkbox" checked={p.status === "draft"} onChange={(e) => set("status", e.target.checked ? "draft" : "published")} />{" "}{__("Черновик (на сайте не видна)")}
            </label>
          </div>
        )}

        {showAi && (
          <PageAi
            draft={{ title: p.title, sections: p.sections }}
            links={links.pages}
            onDraft={(d) => (setP((x) => ({ ...x, title: d.title, sections: d.sections })), setSel(null), setPicker(null))}
            onClose={() => setShowAi(false)}
          />
        )}
        <div className="sec-list">
          <div className="sec-list-h">{__("Секции страницы")}</div>
          {p.sections.map((s, i) => {
            const c = sectionCaption(s);
            const open = sel === i;
            return (
              <div key={i} className={`sec-row-wrap ${open ? "open" : ""}`}>
                <button type="button" className="sec-insert" title={__("Вставить секцию сюда")} onClick={() => setPicker(i)}>
                  +
                </button>
                {picker === i && <SectionPicker onPick={(t) => add(i, t)} onClose={() => setPicker(null)} />}
                <div className="sec-row" onClick={() => setSel(open ? null : i)}>
                  <i>{c.icon}</i>
                  <span>
                    <b>
                      {__(c.label)}
                      {s.sample && (
                        <em className="sec-sample" title={__("Текст из заготовки - замените своим")}>
                          {__("пример")}
                        </em>
                      )}
                    </b>
                    {c.title && <small>{__(c.title)}</small>}
                  </span>
                  <span className="spacer" />
                  <span className="sec-row-btns" onClick={(e) => e.stopPropagation()}>
                    <button type="button" className="ico" title={__("Выше")} disabled={i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button type="button" className="ico" title={__("Ниже")} disabled={i === p.sections.length - 1} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    <button
                      type="button"
                      className="ico"
                      title={__("Повторить")}
                      onClick={() => (setSections((x) => [...x.slice(0, i + 1), structuredClone(x[i]), ...x.slice(i + 1)]), setSel(i + 1))}
                    >
                      ⧉
                    </button>
                    <button
                      type="button"
                      className="ico danger"
                      title={__("Удалить секцию")}
                      onClick={() => (setSections((x) => x.filter((_, j) => j !== i)), setSel(null))}
                    >
                      ✕
                    </button>
                  </span>
                </div>
                {open && (
                  <SectionSettings s={s} blocks={blocks} onBlocksChanged={reloadBlocks} links={links} pageTypes={p.sections.map((x) => x.type)} onChange={(ns) => setSections((x) => x.map((y, j) => (j === i ? ns : y)))} />
                )}
              </div>
            );
          })}
          {picker === p.sections.length ? (
            <SectionPicker onPick={(t) => add(p.sections.length, t)} onClose={() => setPicker(null)} />
          ) : (
            <button type="button" className="btn add-sec" onClick={() => setPicker(p.sections.length)}>
              {__("+ Добавить секцию")}
            </button>
          )}
        </div>

        <div className="page-ed-save">
          {secErrors.length > 0 && (
            <div className="err small">
              {secErrors.map((e, i) => (
                <div key={i}>{e.message}</div>
              ))}
            </div>
          )}
          {errors.some((e) => !["title", "slug", "sections"].includes(e.field)) && <div className="err small">{errors.map((e) => e.message).join("; ")}</div>}
          {note && <div className={`${note.ok ? "note" : "err"} small`}>{note.text}</div>}
          <div className="btns">
            {p.id && (
              <button type="button" className="btn danger" onClick={remove}>
                {__("Удалить")}
              </button>
            )}
            {p.id && <History kind="page" refId={p.id} onRestored={restoredDone} onView={setViewing} />}
            <span className="spacer" />
            {p.id && dirty && (
              <button type="button" className="btn" disabled={busy} onClick={discard}>
                {__("Отменить изменения")}
              </button>
            )}
            <button type="button" className="btn primary" disabled={busy || (!dirty && !!p.id)} onClick={save}>
              {busy ? __("Сохраняю…") : p.id ? (dirty ? __("Сохранить") : __("Сохранено")) : __("Создать страницу")}
            </button>
          </div>
        </div>
      </div>
      <LivePreview
        url={url}
        frameRef={frame}
        onMessage={(d) => {
          const k = (d as { cmsSection?: number })?.cmsSection;
          if (typeof k === "number") (setSel(k), setPicker(null));
        }}
        toolbar={
          viewing ? (
            <span className="lp-ver">
              <span>{__("Версия от {0}", { 0: versionTime(viewing.at) })}</span>
              <button type="button" className="btn sm primary" disabled={busy} onClick={restoreViewed}>
                {__("Вернуть эту")}
              </button>
              <button type="button" className="btn sm" onClick={() => setViewing(null)}>
                {__("Закрыть")}
              </button>
            </span>
          ) : p.id && p.status === "published" ? (
            <a className="btn sm" href={pageUrl} target="_blank">
              {__("Открыть на сайте ↗")}
            </a>
          ) : null
        }
      />
    </div>
  );
}
