"use client";
import { __, adminLang } from "@/core/i18n/admin";
import { useCallback, useEffect, useState } from "react";

interface Kind {
  kind: string;
  label: string;
  fields: { key: string; label: string; type: string; placeholder?: string }[];
  values: { key: string; label: string }[];
}
interface Source {
  id?: string;
  kind: string;
  title: string;
  enabled: boolean;
  block_id: string;
  config: Record<string, unknown> & { map?: Record<string, string> };
  last_run?: string | null;
  last_error?: string | null;
  received?: number;
}
interface Info {
  sources: Source[];
  kinds: Kind[];
  blocks: { id: string; title: string; fields: { key: string; label: string; type: string }[] }[];
}

async function post<T = { ok: boolean; error?: string }>(body: unknown): Promise<T> {
  const res = await fetch("/api/sources", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return res.json().catch(() => ({ ok: false, error: __("Ошибка {0}", { 0: res.status }) }));
}

const hookUrl = (token: string) => `${location.origin}/api/in/${token}`;

/** Подключения: откуда в блоки приходят записи (почта, вебхук). Что делать с ними дальше - в «Правилах». */
export default function SourcesManager() {
  const [info, setInfo] = useState<Info | null>(null);
  const [edit, setEdit] = useState<Source | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [token, setToken] = useState<{ id: string; token: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => fetch("/api/sources").then((r) => r.json()).then(setInfo), []);
  useEffect(() => {
    load();
  }, [load]);
  if (!info) return <main className="install">{__("Загрузка…")}</main>;
  const kindOf = (k: string) => info.kinds.find((x) => x.kind === k);
  const blockTitle = (id: string) => info.blocks.find((b) => b.id === id)?.title ?? id;
  const add = (kind: string) =>
    setEdit({ kind, title: "", enabled: true, block_id: info.blocks[0]?.id ?? "", config: kind === "mail" ? { port: 993 } : {} });

  return (
    <main className="install notify-page">
      <h1>{__("Подключения")}</h1>
      <p className="muted">{__("Письма и запросы других сервисов становятся записями в блоке. Что делать с ними дальше - в")} <a href="/admin/notify">{__("Правилах")}</a>.</p>
      {note && <div className={note.ok ? "ok" : "err"}>{note.text}</div>}
      {!info.blocks.length && <p className="muted">{__("Сначала добавьте блок, куда класть записи.")}</p>}
      {info.sources.length > 0 && (
        <table className="users">
          <tbody>
            {info.sources.map((s) => (
              <tr key={s.id}>
                <td>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={s.enabled}
                      onChange={async (e) => {
                        await post({ op: "toggle", id: s.id, enabled: e.target.checked });
                        load();
                      }}
                    />{" "}
                    <b>{s.title}</b>
                  </label>
                  <div className="muted">
                    {s.title.includes(blockTitle(s.block_id)) ? "" : `${__(kindOf(s.kind)?.label ?? s.kind)} → ${__(blockTitle(s.block_id))} · `}
                    {__("записей: {0}", { 0: s.received ?? 0 })}
                    {s.last_run ? ` · ${new Date(s.last_run).toLocaleString(adminLang())}` : ""}
                  </div>
                  {s.last_error && <div className="err-text">{__(s.last_error)}</div>}
                  {token && token.id === s.id && <HookUrl token={token.token} />}
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {s.kind === "mail" && (
                    <button
                      className="btn sm"
                      disabled={busy === s.id}
                      onClick={async () => {
                        setBusy(s.id!);
                        const r = await post<{ ok: boolean; added: number; error: string | null }>({ op: "poll", id: s.id });
                        setBusy(null);
                        setNote(r.error ? { ok: false, text: __(r.error) } : { ok: true, text: __("Новых писем: {0}", { 0: r.added ?? 0 }) });
                        load();
                      }}
                    >
                      {busy === s.id ? __("Проверяю…") : __("Проверить")}
                    </button>
                  )}
                  {s.kind === "webhook" && (
                    <button
                      className="btn sm"
                      onClick={async () => {
                        if (!confirm(__("Новый адрес? Старый перестанет работать."))) return;
                        const r = await post<{ ok: boolean; token: string }>({ op: "token", id: s.id });
                        if (r.ok) setToken({ id: s.id!, token: r.token });
                      }}
                    >
                      {__("Новый адрес")}
                    </button>
                  )}{" "}
                  <button className="btn sm" onClick={() => setEdit(s)}>
                    {__("Изменить")}
                  </button>{" "}
                  <button
                    className="btn sm danger"
                    onClick={async () => {
                      if (!confirm(__("Удалить «{0}»?", { 0: s.title }))) return;
                      await post({ op: "delete", id: s.id });
                      load();
                    }}
                  >
                    {__("Удалить")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {info.blocks.length > 0 && !edit && (
        <div className="btns">
          {info.kinds.map((k) => (
            <button key={k.kind} className="btn" onClick={() => add(k.kind)}>
              + {__(k.label)}
            </button>
          ))}
        </div>
      )}
      {edit && (
        <SourceForm
          src={edit}
          info={info}
          onCancel={() => setEdit(null)}
          onSaved={(id, t) => {
            setEdit(null);
            setNote({ ok: true, text: __("Сохранено") });
            if (t) setToken({ id, token: t });
            load();
          }}
        />
      )}
    </main>
  );
}

function HookUrl({ token }: { token: string }) {
  const url = hookUrl(token);
  return (
    <div className="hint-box">
      <b>{__("Адрес (показывается один раз):")}</b>
      <div className="row-inline" style={{ gap: 8 }}>
        <input readOnly value={url} onFocus={(e) => e.target.select()} style={{ flex: 1 }} />
        <button className="btn sm" onClick={() => navigator.clipboard?.writeText(url)}>
          {__("Копировать")}
        </button>
      </div>
      <small className="muted">{__("POST, JSON или форма. Ключи - как поля блока.")}</small>
    </div>
  );
}

function SourceForm({ src, info, onCancel, onSaved }: { src: Source; info: Info; onCancel: () => void; onSaved: (id: string, token?: string) => void }) {
  const [s, setS] = useState<Source>(src);
  const [errors, setErrors] = useState<{ field: string; message: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const kind = info.kinds.find((k) => k.kind === s.kind)!;
  const block = info.blocks.find((b) => b.id === s.block_id);
  const cfg = (k: string, v: unknown) => setS((x) => ({ ...x, config: { ...x.config, [k]: v } }));
  const map = s.config.map ?? {};
  const err = (f: string) => errors.filter((e) => e.field === f).map((e) => e.message).join("; ");
  const other = errors.filter((e) => !["block_id", ...kind.fields.map((f) => f.key)].includes(e.field));
  return (
    <div className="notify-card rule-form">
      <h3>{__(kind.label)}</h3>
      <label className="field">
        <span>{__("Куда класть записи")}</span>
        <select value={s.block_id} onChange={(e) => setS({ ...s, block_id: e.target.value, config: { ...s.config, map: {} } })}>
          {info.blocks.map((b) => (
            <option key={b.id} value={b.id}>
              {__(b.title)}
            </option>
          ))}
        </select>
        {err("block_id") && <em className="err-text">{err("block_id")}</em>}
      </label>
      {kind.fields.length > 0 && (
        <div className="row2">
          {kind.fields.map((f) => (
            <label key={f.key} className="field">
              <span>{__(f.label)}</span>
              <input
                type={f.type === "password" ? "password" : f.type === "number" ? "number" : "text"}
                value={f.type === "password" ? String(s.config[f.key] ?? "") : String(s.config[f.key] ?? "")}
                placeholder={f.type === "password" && s.id ? __("не менять") : f.placeholder}
                autoComplete={f.type === "password" ? "new-password" : "off"}
                onChange={(e) => cfg(f.key, e.target.value)}
              />
              {err(f.key) && <em className="err-text">{err(f.key)}</em>}
            </label>
          ))}
        </div>
      )}
      {kind.values.length > 0 && block && (
        <div className="field">
          <span>{__("Что в какое поле")}</span>
          <div className="row2">
            {block.fields
              .filter((f) => f.type !== "image" && f.type !== "file" && f.type !== "ref")
              .map((f) => (
                <label key={f.key} className="field">
                  <span className="muted">{__(f.label)}</span>
                  <select value={map[f.key] ?? ""} onChange={(e) => cfg("map", { ...map, [f.key]: e.target.value })}>
                    <option value="">{__("само")}</option>
                    {kind.values.map((v) => (
                      <option key={v.key} value={v.key}>
                        {__(v.label)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
          </div>
          {block.fields.some((f) => f.type === "file") && <small className="muted">{__("Вложения - в поля «файл».")}</small>}
        </div>
      )}
      <label className="field">
        <span>{__("Название (необязательно)")}</span>
        <input value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} />
      </label>
      {other.length > 0 && <div className="err">{other.map((e) => __(e.message)).join("; ")}</div>}
      <div className="btns">
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await post<{ ok: boolean; id: string; token?: string; errors?: { field: string; message: string }[] }>({ op: "save", source: s });
            setBusy(false);
            if (r.ok) onSaved(r.id, r.token);
            else setErrors(r.errors ?? []);
          }}
        >
          {busy ? __("Подключаю…") : __("Сохранить")}
        </button>
        <button className="btn" onClick={onCancel}>
          {__("Отмена")}
        </button>
      </div>
    </div>
  );
}
