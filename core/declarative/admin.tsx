"use client";
import { __ } from "@/core/i18n/admin";
import { useEffect, useRef, useState } from "react";
import type { FieldError, FormWindowProps, ListWindowProps, MasterWindowProps } from "../registry/types";
import ImageField from "../ui/image-field";
import FileField from "../ui/file-field";
import { AttachBar, useAttachments } from "../ui/attach";
import History from "../ui/history";
import PayBox from "../payments/pay-box";
import { statusColor, type BlockSpec, type SpecField } from "./spec";

/**
 * Окно загруженного блока в админке: список, форма и ИИ-мастер. Всё строится
 * по описанию блока (spec) - у блока нет своего кода интерфейса.
 */
async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !(data && "errors" in data)) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}
const act = <T,>(blockId: string, name: string, body?: unknown) => call<T>(`/api/blocks/${blockId}/action/${name}`, body);

const specCache = new Map<string, Promise<{ spec: BlockSpec; ai: boolean }>>();
function useSpec(blockId: string) {
  const [v, setV] = useState<{ spec: BlockSpec; ai: boolean } | null>(null);
  useEffect(() => {
    if (!specCache.has(blockId)) specCache.set(blockId, act(blockId, "spec"));
    specCache.get(blockId)!.then(setV).catch(() => specCache.delete(blockId));
  }, [blockId]);
  return v;
}

interface Row {
  id: string;
  title: string;
  status: string;
  stage: string | null;
  slug: string;
  image: string | null;
  refs: string;
  warn?: string[];
}

/** Цветная метка статуса. */
export function StageBadge({ s, stage }: { s: BlockSpec; stage: string | null }) {
  const st = s.statuses?.find((x) => x.key === stage);
  if (!st) return null;
  return <span className={`stage stage-${statusColor(s, st.key)}`}>{__(st.label)}</span>;
}

export function DeclList({ blockId, refreshKey, selectedId, onOpen, onNew }: ListWindowProps) {
  const sp = useSpec(blockId);
  const [all, setAll] = useState<Row[] | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    act<Row[]>(blockId, "list").then(setAll).catch(() => setAll([]));
  }, [blockId, refreshKey, reload]);
  const s = sp?.spec;
  const rows = all && filter ? all.filter((r) => r.stage === filter) : all;
  const count = (k: string) => all?.filter((r) => r.stage === k).length ?? 0;
  return (
    <div className="pad">
      <div className="row-inline" style={{ justifyContent: "space-between", marginBottom: 10 }}>
        <strong>{s?.item.plural ?? __("Записи")}</strong>
        <span className="row-inline" style={{ gap: 6 }}>
          <button className={`btn sm ${tableOpen ? "on" : ""}`} title={__("Скачать или загрузить таблицу Excel")} onClick={() => setTableOpen(!tableOpen)}>
            {__("Таблица")}
          </button>
          <button className="btn sm" onClick={onNew}>
            {__("+ Добавить")}
          </button>
        </span>
      </div>
      {tableOpen && s && <TablePanel blockId={blockId} spec={s} onImported={() => setReload((x) => x + 1)} />}
      {s?.statuses && !!all?.length && (
        <div className="stage-filter">
          <button className={!filter ? "on" : ""} onClick={() => setFilter(null)}>
            {__("Все")}{" "}<small>{all.length}</small>
          </button>
          {s.statuses.map((st) => (
            <button key={st.key} className={filter === st.key ? "on" : ""} onClick={() => setFilter(filter === st.key ? null : st.key)}>
              <i className={`dot stage-${statusColor(s, st.key)}`} />
              {__(st.label)} <small>{count(st.key)}</small>
            </button>
          ))}
        </div>
      )}
      {!rows ? (
        <p className="muted">{__("Загрузка…")}</p>
      ) : !rows.length && filter ? (
        <p className="muted">{__("В этом статусе записей нет.")}</p>
      ) : !rows.length ? (
        <p className="muted">{__("Пока пусто. Нажмите «+ Добавить»")}{sp?.ai ? __(" или напишите ИИ-мастеру справа") : ""}.</p>
      ) : (
        <ul className="items">
          {rows.map((r) => (
            <li key={r.id} className={`${r.id === selectedId ? "sel" : ""} ${r.image ? "with-img" : ""}`} onClick={() => onOpen(r.id)}>
              {r.image && <img src={r.image} alt="" />}
              <span>
                <b>
                  {r.title || __("без названия")} {s && <StageBadge s={s} stage={r.stage} />}
                  {r.warn?.map((w) => (
                    <span key={w} className="stage stage-red" title={__("Меньше порога")}>
                      {__("мало ·")}{" "}{w}
                    </span>
                  ))}
                </b>
                <small className="muted">
                  {[r.refs, s?.site?.detail ? `/${s.site.path}/${r.slug}` : "", r.status === "draft" && s?.site ? __("черновик") : ""].filter(Boolean).join(" · ")}
                </small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface ImportPlan {
  columns: { header: string; field: string | null; label: string | null }[];
  rows: { line: number; title: string; errors: string[]; duplicate: boolean }[];
  ok: number;
  bad: number;
  duplicates: number;
  total: number;
}

/** Таблица: скачать записи для Excel или загрузить их из таблицы (сначала проверка, потом добавление). */
const norm = (x: string) => x.trim().toLowerCase();

function TablePanel({ blockId, spec, onImported }: { blockId: string; spec: BlockSpec; onImported: () => void }) {
  const [file, setFile] = useState<{ name: string; b64: string } | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [skip, setSkip] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Сопоставление колонок, которое сделал ИИ, - тем же отправляется и добавление.
  const [mapping, setMapping] = useState<(string | null)[] | null>(null);
  const [aiMapped, setAiMapped] = useState(false);
  const send = async (f: { b64: string; name: string }, commit: boolean, skipDup: boolean, map = mapping) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/records/${blockId}/csv`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ file: f.b64, name: f.name, commit, skip_duplicates: skipDup, ...(map ? { mapping: map } : {}) }),
      });
      const r = await res.json().catch(() => ({ error: __("Ошибка {0}", { 0: res.status }) }));
      if (!r.ok) {
        setPlan(null);
        setMsg({ ok: false, text: r.error ?? __("Ошибка") });
      } else if (commit) {
        setPlan(null);
        setFile(null);
        setMsg({ ok: true, text: __("Добавлено записей: {0}", { 0: r.added }) });
        onImported();
      } else {
        setPlan(r.plan);
        if (r.mapping) setMapping(r.mapping);
        if (r.ai_mapped) setAiMapped(true);
      }
    } finally {
      setBusy(false);
    }
  };
  const pick = (f: File | undefined) => {
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      const b64 = String(rd.result).split(",")[1] ?? "";
      setFile({ name: f.name, b64 });
      setMapping(null);
      setAiMapped(false);
      void send({ b64, name: f.name }, false, skip, null);
    };
    rd.readAsDataURL(f);
  };
  const cols = spec.fields.filter((f) => f.type !== "image" && f.type !== "file").map((f) => f.label);
  return (
    <div className="table-panel">
      <div className="row-inline" style={{ gap: 8, flexWrap: "wrap" }}>
        <a className="btn sm" href={`/api/records/${blockId}/csv`} download>
          {__("Скачать для Excel")}
        </a>
        <label className="btn sm">
          {__("Загрузить из таблицы…")}
          <input type="file" accept=".csv,.txt,.xlsx,text/csv" hidden onChange={(e) => pick(e.target.files?.[0])} />
        </label>
      </div>
      <small className="muted">
        {__("Excel (.xlsx) или CSV. Первая строка - названия колонок:")}{" "}{cols.join(", ")}
        {spec.statuses ? __(", Статус") : ""}{__(". Названы иначе - колонки сопоставит ИИ.")}
      </small>
      {msg && <div className={msg.ok ? "ok" : "err"}>{msg.text}</div>}
      {plan && file && (
        <div className="import-plan">
          <div>
            <b>{__(file.name)}</b>{__(": строк")}{" "}{plan.total}{__(", годных")}{" "}{plan.ok}
            {plan.bad ? __(", с ошибками {0}", { 0: plan.bad }) : ""}
            {plan.duplicates ? __(", уже есть {0}", { 0: plan.duplicates }) : ""}
          </div>
          <div className="muted small">
            {aiMapped ? __("Колонки (сопоставил ИИ):") : __("Колонки:")}{" "}
            {plan.columns.map((c, i) => (
              <span key={i} className={c.field || c.label ? "" : "skip"}>
                {c.header}
                {c.label && aiMapped && norm(c.label) !== norm(c.header) ? ` → ${c.label}` : ""}
                {c.field || c.label ? "" : __(" (пропущена)")}
                {i < plan.columns.length - 1 ? ", " : ""}
              </span>
            ))}
          </div>
          {plan.rows.some((r) => r.errors.length) && (
            <ul className="import-errors">
              {plan.rows
                .filter((r) => r.errors.length)
                .slice(0, 20)
                .map((r) => (
                  <li key={r.line}>
                    {__("Строка")}{" "}{r.line}
                    {r.title ? ` «${__(r.title)}»` : ""}: {r.errors.join("; ")}
                  </li>
                ))}
            </ul>
          )}
          {plan.duplicates > 0 && (
            <label className="check">
              <input
                type="checkbox"
                checked={skip}
                onChange={(e) => {
                  setSkip(e.target.checked);
                  void send(file, false, e.target.checked);
                }}
              />{" "}
              {__("Пропустить записи, которые уже есть (то же название)")}
            </label>
          )}
          <div className="row-inline" style={{ gap: 8 }}>
            <button className="btn primary sm" disabled={busy || !plan.ok} onClick={() => send(file, true, skip)}>
              {__("Добавить")}{" "}{plan.ok}
            </button>
            <button className="btn sm" onClick={() => (setPlan(null), setFile(null))}>
              {__("Отмена")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type Values = Record<string, string | number | boolean | null>;

const emptyValues = (s: BlockSpec): Values => Object.fromEntries(s.fields.map((f) => [f.key, f.type === "checkbox" ? false : null]));

/** ISO -> значение поля datetime-local (по часам компьютера) и обратно. */
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

export function DeclForm({ blockId, itemId, draft, draftVersion, onApplied, onNew, onChanged }: FormWindowProps) {
  const sp = useSpec(blockId);
  const s = sp?.spec;
  const [v, setV] = useState<Values>({});
  const [status, setStatus] = useState<"published" | "draft">("published");
  const [stage, setStage] = useState<string | null>(null);
  const [refOpts, setRefOpts] = useState<Record<string, { id: string; title: string }[]>>({});
  const [totals, setTotals] = useState<{ key: string; label: string; value: number | null; suffix?: string }[]>([]);
  const [links, setLinks] = useState<{ block_title: string; field_label: string; count: number; items: { id: string; title: string }[] }[]>([]);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Показ на сайте по расписанию (время - в поле datetime-local, по часам компьютера).
  const [sched, setSched] = useState<{ publish_at: string; unpublish_at: string }>({ publish_at: "", unpublish_at: "" });
  const [schedOpen, setSchedOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const restored = useRef(false);

  useEffect(() => {
    if (!s) return;
    setErrors([]);
    setNote(restored.current ? __("Версия возвращена.") : null);
    restored.current = false;
    setLinks([]);
    setTotals([]);
    setSched({ publish_at: "", unpublish_at: "" });
    setSchedOpen(false);
    if (itemId && s.site)
      act<{ publish_at: string | null; unpublish_at: string | null }>(blockId, "schedule_get", { id: itemId })
        .then((r) => {
          setSched({ publish_at: toLocal(r.publish_at), unpublish_at: toLocal(r.unpublish_at) });
          setSchedOpen(!!(r.publish_at || r.unpublish_at));
        })
        .catch(() => {});
    if (!itemId) {
      setV(emptyValues(s));
      setStatus("published");
      setStage(s.statuses?.[0]?.key ?? null);
      return;
    }
    act<{ data: Values; status: "published" | "draft"; stage: string | null }>(blockId, "get", { id: itemId })
      .then((r) => (setV({ ...emptyValues(s), ...r.data }), setStatus(r.status), setStage(r.stage ?? s.statuses?.[0]?.key ?? null)))
      .catch((e) => setNote(e.message));
    act<typeof links>(blockId, "backlinks", { id: itemId }).then(setLinks).catch(() => setLinks([]));
    if (s.totals?.length) act<typeof totals>(blockId, "totals", { id: itemId }).then(setTotals).catch(() => setTotals([]));
  }, [itemId, s, blockId, reload]);

  // Варианты для полей-связей (записи связанных блоков). Обновляются вместе со списком.
  useEffect(() => {
    if (!s) return;
    for (const f of s.fields.filter((x) => x.type === "ref"))
      act<{ id: string; title: string }[]>(blockId, "ref_options", { field: f.key })
        .then((o) => setRefOpts((cur) => ({ ...cur, [f.key]: o })))
        .catch(() => {});
  }, [s, blockId, itemId]);

  // Черновик от мастера: заполняет форму, сохраняет пользователь. Зависит и от s: если мастер ответил,
  // когда форма только открылась и описание полей ещё грузится, черновик подставится после загрузки.
  useEffect(() => {
    if (!s || !draftVersion || !draft) return;
    const d = draft as Values & { _image_id?: string };
    setV((cur) => ({ ...cur, ...Object.fromEntries(s.fields.filter((f) => f.key in d).map((f) => [f.key, d[f.key]])) }));
    setNote(__("Мастер заполнил форму - проверьте и нажмите «Сохранить»."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftVersion, s]);

  if (!s) return <p className="muted pad">{__("Загрузка…")}</p>;
  const err = (k: string) => errors.find((e) => e.field === k)?.message;
  const set = (k: string, val: Values[string]) => setV((cur) => ({ ...cur, [k]: val }));

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      const r = await call<{ ok: boolean; id?: string; errors?: FieldError[]; error?: string }>(`/api/blocks/${blockId}/apply`, { id: itemId, data: v, status, stage });
      if (!r.ok) {
        setErrors(r.errors ?? [{ field: "_", message: r.error ?? __("Ошибка") }]);
        return;
      }
      setErrors([]);
      if (s!.site && (schedOpen || sched.publish_at || sched.unpublish_at)) {
        const sr = await act<{ ok: boolean; errors?: FieldError[] }>(blockId, "schedule_set", { id: r.id, publish_at: fromLocal(sched.publish_at), unpublish_at: fromLocal(sched.unpublish_at) });
        if (!sr.ok) {
          setErrors(sr.errors ?? []);
          if (!itemId) onApplied(r.id!);
          return;
        }
      }
      // Новая запись сохранена - форма снова пустая, для следующей.
      if (!itemId) {
        setSched({ publish_at: "", unpublish_at: "" });
        setSchedOpen(false);
        setV(emptyValues(s!));
        setStatus("published");
        setStage(s!.statuses?.[0]?.key ?? null);
      }
      onApplied(r.id!);
    } catch (e) {
      setErrors([{ field: "_", message: (e as Error).message }]);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!itemId || !confirm(__("Удалить «{0}»?", { 0: String(v[s!.title_field] ?? "") }))) return;
    const r = await act<{ ok: boolean; error?: string }>(blockId, "delete", { id: itemId });
    if (!r.ok) return setNote(r.error ?? __("Не удалось удалить"));
    onApplied(itemId);
    onNew();
  }

  return (
    <form className="pad page-form" onSubmit={(e) => (e.preventDefault(), save())}>
      <h3>{itemId ? __("Изменить: {0}", { 0: s.item.name.toLowerCase() }) : __("Новая запись: {0}", { 0: s.item.name.toLowerCase() })}</h3>
      {s.statuses && (
        <div className={`field ${err("_stage") ? "has-err" : ""}`}>
          <span>{__("Статус")}</span>
          <div className="stage-pick">
            {s.statuses.map((st) => (
              <button type="button" key={st.key} className={`stage stage-${statusColor(s, st.key)} ${stage === st.key ? "on" : ""}`} onClick={() => setStage(st.key)}>
                {__(st.label)}
              </button>
            ))}
          </div>
          {err("_stage") && <em>{err("_stage")}</em>}
        </div>
      )}
      {s.fields.map((f) => (
        <Field key={f.key} f={f} value={v[f.key] ?? null} error={err(f.key)} options={refOpts[f.key]} onChange={(val) => set(f.key, val)} />
      ))}
      {s.site && (
      <label className="check">
        <input type="checkbox" checked={status === "draft"} onChange={(e) => setStatus(e.target.checked ? "draft" : "published")} />{" "}{__("Черновик (на сайте не видна)")}
      </label>
      )}
      {s.site && !schedOpen && (
        <button type="button" className="link-btn small" onClick={() => setSchedOpen(true)}>
          {__("По расписанию…")}
        </button>
      )}
      {s.site && schedOpen && (
        <div className="sched">
            <label className={`field ${err("publish_at") ? "has-err" : ""}`}>
              <span>{__("Показать на сайте")}</span>
              <input
                type="datetime-local"
                value={sched.publish_at}
                onChange={(e) => {
                  setSched({ ...sched, publish_at: e.target.value });
                  // Покажется в срок - до срока не видна.
                  if (e.target.value) setStatus("draft");
                }}
              />
              {err("publish_at") && <em>{err("publish_at")}</em>}
            </label>
            <label className={`field ${err("unpublish_at") ? "has-err" : ""}`}>
              <span>{__("Убрать с сайта")}</span>
              <input type="datetime-local" value={sched.unpublish_at} onChange={(e) => setSched({ ...sched, unpublish_at: e.target.value })} />
              {err("unpublish_at") && <em>{err("unpublish_at")}</em>}
            </label>
        </div>
      )}
      {err("_") && <div className="err">{err("_")}</div>}
      {note && <p className="muted">{note}</p>}
      <div className="btns">
        <button className="btn primary" disabled={busy}>
          {busy ? __("Сохраняю…") : __("Сохранить")}
        </button>
        {itemId && (
          <button type="button" className="btn danger" onClick={remove}>
            {__("Удалить")}
          </button>
        )}
        {itemId && (
          <History
            kind="record"
            refId={itemId}
            block={blockId}
            onRestored={() => {
              restored.current = true;
              setReload((n) => n + 1);
              onChanged?.();
            }}
          />
        )}
      </div>
      {totals.length > 0 && (
        <div className="backlinks totals">
          <h4>{__("Итоги")}</h4>
          {totals.map((t) => (
            <div key={t.key} className="total-row">
              <span>{__(t.label)}</span>
              <b>{t.value === null ? "—" : `${t.value.toLocaleString("ru-RU", { maximumFractionDigits: 2 })}${t.suffix ? " " + t.suffix : ""}`}</b>
            </div>
          ))}
        </div>
      )}
      {itemId && <PayBox key={itemId} blockId={blockId} recordId={itemId} />}
      {links.length > 0 && (
        <div className="backlinks">
          <h4>{__("Связанные записи")}</h4>
          {links.map((l) => (
            <div key={l.block_title + l.field_label}>
              <b>{l.block_title}</b> <small className="muted">({l.field_label.toLowerCase()}, {l.count})</small>
              <ul>
                {l.items.map((i) => (
                  <li key={i.id}>{i.title || __("без названия")}</li>
                ))}
                {l.count > l.items.length && <li className="muted">{__("и ещё")}{" "}{l.count - l.items.length}</li>}
              </ul>
            </div>
          ))}
        </div>
      )}
    </form>
  );
}

function Field({ f, value, error, options, onChange }: { f: SpecField; value: Values[string]; error?: string; options?: { id: string; title: string }[]; onChange: (v: Values[string]) => void }) {
  const label = f.label + (f.required ? " *" : "");
  if (f.type === "image")
    return (
      <div className={error ? "has-err" : ""}>
        <ImageField label={label} value={(value as string) ?? null} onChange={onChange} hint={f.hint} />
        {error && <em className="err-text">{error}</em>}
      </div>
    );
  if (f.type === "file")
    return (
      <div className={error ? "has-err" : ""}>
        <FileField label={label} value={(value as string) ?? null} onChange={onChange} hint={f.hint} />
        {error && <em className="err-text">{error}</em>}
      </div>
    );
  if (f.type === "checkbox")
    return (
      <label className="check">
        <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} /> {__(f.label)}
      </label>
    );
  const str = value === null || value === undefined ? "" : String(value);
  let input: React.ReactNode;
  if (f.type === "textarea" || f.type === "richtext")
    input = <textarea rows={f.type === "richtext" ? 8 : 4} value={str} onChange={(e) => onChange(e.target.value)} />;
  else if (f.type === "ref")
    input = (
      <select value={str} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{options ? (options.length ? __("— выберите —") : __("— пока нет записей —")) : __("Загрузка…")}</option>
        {options?.map((o) => (
          <option key={o.id} value={o.id}>
            {o.title || __("без названия")}
          </option>
        ))}
      </select>
    );
  else if (f.type === "select")
    input = (
      <select value={str} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">—</option>
        {f.options!.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  else {
    const type = f.type === "number" ? "text" : f.type === "date" ? "date" : f.type === "email" ? "email" : f.type === "url" ? "url" : f.type === "phone" ? "tel" : "text";
    input = <input type={type} inputMode={f.type === "number" ? "decimal" : undefined} value={str} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <label className={`field ${error ? "has-err" : ""}`}>
      <span>
        {label}
        {f.suffix ? `, ${f.suffix}` : ""}
      </span>
      {input}
      {f.type === "richtext" && <small className="muted">{__("Пустая строка - новый абзац · ## подзаголовок · - список · **жирный** · [текст](https://ссылка)")}</small>}
      {f.hint && <small className="muted">{__(f.hint)}</small>}
      {error && <em>{error}</em>}
    </label>
  );
}

interface Reply {
  step: string;
  say: string;
  draft: Values | null;
  image_id?: string | null;
  fallback?: boolean;
}

export function DeclMaster({ blockId, itemId, sessionKey, appliedVersion, onDraft }: MasterWindowProps) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<{ who: "user" | "master"; text: string; tag?: string }[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const url = `/api/blocks/${blockId}/master`;
  const att = useAttachments();

  function show(r: Reply) {
    setMsgs((m) => [...m, { who: "master", text: r.say, tag: r.fallback ? __("ручной режим") : r.step === "redirect" ? __("вне блока") : undefined }]);
    if (r.draft && (r.step === "draft_review" || r.step === "clarify")) onDraft(r.draft);
  }

  useEffect(() => {
    let alive = true;
    setMsgs([]);
    setBusy(true);
    call<{ session_id: string; reply: Reply }>(url, { event: "start", item_id: itemId })
      .then((r) => {
        if (!alive) return;
        setSessionId(r.session_id);
        setMsgs([{ who: "master", text: r.reply.say, tag: r.reply.fallback ? __("ручной режим") : undefined }]);
      })
      .catch((e) => alive && setMsgs([{ who: "master", text: e.message, tag: __("ошибка") }]))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey]);

  useEffect(() => {
    if (!appliedVersion || !sessionId) return;
    call<{ session_id: string; reply: Reply }>(url, { session_id: sessionId, event: "applied" }).then((r) => show(r.reply));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedVersion]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [msgs]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const message = text.trim();
    if ((!message && !att.files.length) || busy) return;
    const names = att.files.map((f) => "📎 " + (f.name || __("скриншот")));
    setText("");
    setMsgs((m) => [...m, { who: "user", text: [message, ...names].filter(Boolean).join("\n") }]);
    setBusy(true);
    try {
      const attachments = await att.payload();
      att.clear();
      const r = await call<{ session_id: string; reply: Reply }>(url, { session_id: sessionId, message, attachments });
      setSessionId(r.session_id);
      show(r.reply);
    } catch (err) {
      setMsgs((m) => [...m, { who: "master", text: (err as Error).message, tag: __("ошибка") }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat">
      <div className="chat-head">
        <strong>{__("ИИ-мастер")}</strong>
        <span className="muted">{itemId ? __("редактирование") : __("создание")}</span>
      </div>
      <div className="chat-log">
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.who}`}>
            {m.tag && <span className="tag">{m.tag}</span>}
            {m.text}
          </div>
        ))}
        {busy && <div className="msg master muted">…</div>}
        <div ref={bottom} />
      </div>
      <form className="chat-in" onSubmit={send}>
        <textarea
          value={text}
          rows={3}
          placeholder={__("Текст, ссылка, файл или скриншот (Ctrl+V)")}
          onChange={(e) => setText(e.target.value)}
          {...att.bind}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) send(e);
          }}
        />
        <div className="chat-actions">
          <AttachBar a={att} disabled={busy} />
          <button className="btn primary" disabled={busy || (!text.trim() && !att.files.length)}>
            {__("Отправить")}
          </button>
        </div>
      </form>
    </div>
  );
}
