"use client";

import { __, adminLang } from "@/core/i18n/admin";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dirOf, languageName } from "@/core/site/i18n";

interface Item {
  kind: string;
  ref: string;
  title: string;
  group: string;
  path: string | null;
  total: number;
  done: number;
  outdated: number;
}

interface Text {
  path: string;
  label: string[];
  value: string;
  long?: boolean;
  t: string;
  outdated: boolean;
}

interface Doc {
  kind: string;
  ref: string;
  title: string;
  href: string | null;
  texts: Text[];
  total: number;
  done: number;
  outdated: number;
}

type Filter = "all" | "todo" | "old";

/** Часть подписи: «Пункт 2» переводится как «Пункт» + номер. */
const part = (p: string) => {
  const m = /^(.*\D) (\d+)$/.exec(p);
  return m ? `${__(m[1])} ${m[2]}` : __(p);
};

const ready = (x: { total: number; done: number; outdated: number }) => x.done === x.total && !x.outdated;

/** Состояние перевода коротко: «Готово», «Нет перевода», «3 из 8», «Устарело». */
function Status({ x }: { x: { total: number; done: number; outdated: number } }) {
  if (x.outdated) return <span className="tr-st old">{__("Устарело")}</span>;
  if (ready(x)) return <span className="tr-st ok">{__("Готово")}</span>;
  if (!x.done) return <span className="tr-st none">{__("Нет перевода")}</span>;
  return (
    <span className="tr-st part">
      {x.done} {__("из")} {x.total}
    </span>
  );
}

async function api(body: unknown) {
  const r = await fetch("/api/translations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const x = await r.json();
  if (!r.ok) throw new Error(x.error ?? __("Не получилось"));
  return x;
}

export default function Translations({ main, langs, owner, open }: { main: string; langs: string[]; owner: boolean; open: { kind: string; ref: string; lang?: string } | null }) {
  const [lang, setLang] = useState(open?.lang && langs.includes(open.lang) ? open.lang : (langs[0] ?? ""));
  const [items, setItems] = useState<Item[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [sel, setSel] = useState<{ kind: string; ref: string } | null>(open ? { kind: open.kind, ref: open.ref } : null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"" | "save" | "ai">("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const stop = useRef(false);
  const [bulkMsg, setBulkMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadList = useCallback(async () => {
    if (!lang) return;
    const r = await fetch(`/api/translations?lang=${lang}`);
    const x = await r.json();
    setItems(r.ok ? x.items : []);
  }, [lang]);

  useEffect(() => {
    setItems(null);
    loadList();
  }, [loadList]);

  useEffect(() => {
    setDoc(null);
    setEdits({});
    setMsg(null);
    if (!sel || !lang) return;
    fetch(`/api/translations?lang=${lang}&kind=${sel.kind}&ref=${sel.ref}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((x) => setDoc(x));
  }, [sel, lang]);

  const dirty = Object.keys(edits).length > 0;
  /** Обновить строку списка по ответу сервера. */
  const patchItem = (d: Doc) => setItems((cur) => cur?.map((i) => (i.kind === d.kind && i.ref === d.ref ? { ...i, done: d.done, total: d.total, outdated: d.outdated } : i)) ?? cur);

  async function save(silent = false) {
    if (!doc || !dirty) return;
    setBusy("save");
    setMsg(null);
    try {
      const x: Doc = await api({ lang, kind: doc.kind, ref: doc.ref, values: edits });
      patchItem(x);
      if (!silent) {
        setDoc(x);
        setEdits({});
        setMsg({ ok: true, text: __("Сохранено - на сайте уже перевод.") });
      }
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }

  /** Открыть другой текст. Несохранённое не теряется - сохраняется само. */
  async function pick(i: { kind: string; ref: string }) {
    if (dirty) await save(true);
    setSel({ kind: i.kind, ref: i.ref });
  }

  async function switchLang(l: string) {
    if (dirty) await save(true);
    setLang(l);
  }

  /** ИИ переводит непереведённое и устаревшее в окне - проверить и сохранить. */
  async function ai() {
    if (!doc) return;
    setBusy("ai");
    setMsg(null);
    try {
      const x = await api({ lang, kind: doc.kind, ref: doc.ref, ai: "missing" });
      const n = Object.keys(x.values).length;
      setEdits((cur) => ({ ...cur, ...x.values }));
      setMsg({ ok: true, text: n ? __("Готово. Проверьте перевод и нажмите «Сохранить».") : __("Всё уже переведено.") });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }

  /** Перевести всё недостающее на языке - по очереди, с сохранением. */
  async function aiAll() {
    if (!items) return;
    if (dirty) await save(true);
    const todo = items.filter((i) => !ready(i));
    const st = { done: 0, total: todo.length };
    stop.current = false;
    setBulk({ ...st });
    setBulkMsg(null);
    try {
      for (const i of todo) {
        if (stop.current) break;
        const x: Doc = await api({ lang, kind: i.kind, ref: i.ref, ai: "missing", save: true });
        patchItem(x);
        if (sel && sel.kind === i.kind && sel.ref === i.ref) {
          setDoc(x);
          setEdits({});
        }
        st.done++;
        setBulk({ ...st });
      }
      setBulkMsg({ ok: true, text: stop.current ? __("Остановлено.") : __("Готово. Проверьте переводы - ИИ может ошибаться в названиях и терминах.") });
    } catch (e) {
      setBulkMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBulk(null);
    }
  }

  const sum = useMemo(() => {
    const all = items ?? [];
    return { total: all.reduce((a, i) => a + i.total, 0), done: all.reduce((a, i) => a + i.done, 0), old: all.filter((i) => i.outdated).length, todo: all.filter((i) => !ready(i)).length };
  }, [items]);

  const shown = (items ?? []).filter((i) => (filter === "todo" ? !ready(i) : filter === "old" ? i.outdated > 0 : true));
  const groups = [...new Set(shown.map((i) => i.group))];

  if (!langs.length)
    return (
      <main className="install">
        <h1>{__("Переводы")}</h1>
        <div className="hint-box">
          {__("У сайта один язык.")}{" "}
          {owner ? (
            <>
              {__("Добавьте другие языки в")} <a href="/admin/site">{__("«Настройках сайта»")}</a>.
            </>
          ) : (
            __("Другие языки добавляет владелец в «Настройках сайта».")
          )}
        </div>
      </main>
    );

  return (
    <div className={`tr${sel ? " tr-open" : ""}`}>
      <aside className="tr-side">
        <div className="tr-head">
          <h1>{__("Переводы")}</h1>
          <div className="seg wrap">
            {langs.map((l) => (
              <button key={l} type="button" className={l === lang ? "on" : ""} onClick={() => switchLang(l)}>
                {languageName(l, adminLang())}
              </button>
            ))}
          </div>
          {items && (
            <>
              <div className="tr-sum">
                <div className="tr-bar">
                  <i style={{ width: `${sum.total ? Math.round((100 * sum.done) / sum.total) : 100}%` }} />
                </div>
                <small className="muted">
                  {__("Переведено")} {sum.done} {__("из")} {sum.total}
                  {sum.old > 0 && (
                    <>
                      {" · "}
                      <b className="tr-old-n">
                        {__("устарело:")} {sum.old}
                      </b>
                    </>
                  )}
                </small>
              </div>
              {bulk ? (
                <div className="tr-bulk">
                  <span className="small">
                    {__("Перевожу…")} {bulk.done} {__("из")} {bulk.total}
                  </span>
                  <button type="button" className="btn sm" onClick={() => (stop.current = true)}>
                    {__("Остановить")}
                  </button>
                </div>
              ) : (
                sum.todo > 0 && (
                  <button type="button" className="btn primary sm" disabled={!!busy} onClick={aiAll}>
                    {__("Перевести недостающее с ИИ")}
                  </button>
                )
              )}
              {bulkMsg && <div className={`msg small ${bulkMsg.ok ? "ok" : "err"}`}>{bulkMsg.text}</div>}
              <div className="seg tr-filter">
                {(
                  [
                    ["all", __("Все")],
                    ["todo", __("Не готово")],
                    ["old", __("Устарело")],
                  ] as [Filter, string][]
                ).map(([k, t]) => (
                  <button key={k} type="button" className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>
                    {t}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="tr-list">
          {!items && <p className="muted small tr-pad">{__("Загрузка…")}</p>}
          {items && !shown.length && <p className="muted small tr-pad">{filter === "all" ? __("Переводить пока нечего.") : __("Здесь пусто - всё готово.")}</p>}
          {groups.map((g) => (
            <div key={g} className="tr-group">
              <div className="tr-group-h">{__(g)}</div>
              {shown
                .filter((i) => i.group === g)
                .map((i) => (
                  <button key={i.kind + i.ref} type="button" className={`tr-item${sel?.kind === i.kind && sel.ref === i.ref ? " on" : ""}`} onClick={() => pick(i)}>
                    <span className="tr-item-t">{__(i.title)}</span>
                    <Status x={i} />
                  </button>
                ))}
            </div>
          ))}
        </div>
      </aside>

      <section className="tr-main">
        {!sel && (
          <div className="tr-empty">
            <p>{__("Выберите слева, что переводить.")}</p>
            <p className="muted small">
              {__("Чего нет в переводе, на сайте показывается на основном языке")} ({languageName(main, adminLang())}).
            </p>
          </div>
        )}
        {sel && !doc && <p className="muted tr-pad">{__("Загрузка…")}</p>}
        {doc && (
          <>
            <div className="tr-doc-h">
              <button type="button" className="btn sm tr-back" onClick={() => setSel(null)}>
                ← {__("К списку")}
              </button>
              <div className="tr-doc-title">
                <h2>{__(doc.title)}</h2>
                <Status x={doc} />
              </div>
              {doc.href && (
                <a className="btn sm" href={doc.href} target="_blank" rel="noopener">
                  {__("Открыть на сайте")} ↗
                </a>
              )}
            </div>
            <div className="tr-cols muted small">
              <span>{languageName(main, adminLang())}</span>
              <span>{languageName(lang, adminLang())}</span>
            </div>
            <div className="tr-rows">
              {doc.texts.map((x) => {
                const v = edits[x.path] ?? x.t;
                const set = (s: string) => setEdits((cur) => ({ ...cur, [x.path]: s }));
                const old = x.outdated && edits[x.path] === undefined;
                return (
                  <div key={x.path} className={`tr-row${old ? " old" : ""}${!v ? " miss" : ""}`}>
                    <div className="tr-label">{x.label.map(part).join(" · ")}</div>
                    <div className="tr-src" dir={dirOf(main)}>
                      {x.value}
                    </div>
                    {x.long ? (
                      <textarea dir={dirOf(lang)} lang={lang} value={v} rows={Math.min(10, Math.max(3, Math.ceil(x.value.length / 70)))} placeholder={__("Нет перевода")} onChange={(e) => set(e.target.value)} />
                    ) : (
                      <input dir={dirOf(lang)} lang={lang} value={v} placeholder={__("Нет перевода")} onChange={(e) => set(e.target.value)} />
                    )}
                    {old && <small className="tr-old-note">{__("Оригинал изменился после перевода")}</small>}
                  </div>
                );
              })}
            </div>
            <div className="tr-save">
              {msg && <div className={`msg small ${msg.ok ? "ok" : "err"}`}>{msg.text}</div>}
              <div className="btns">
                <button type="button" className="btn" disabled={!!busy || !!bulk} onClick={ai}>
                  {busy === "ai" ? __("Перевожу…") : __("Перевести с ИИ")}
                </button>
                <button type="button" className="btn primary" disabled={!dirty || !!busy} onClick={() => save()}>
                  {busy === "save" ? __("Сохраняю…") : __("Сохранить")}
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
