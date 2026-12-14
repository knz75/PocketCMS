"use client";
import { useEffect, useRef, useState } from "react";
import { __ } from "@/core/i18n/admin";

/** Поле «файл» в формах админки: загрузка в /api/files, ссылка на скачивание. value - id файла. */
export default function FileField({ label, value, onChange, hint }: { label: string; value: string | null; onChange: (id: string | null) => void; hint?: string }) {
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!value) return setName(null);
    let off = false;
    fetch(`/api/files?id=${value}`)
      .then((r) => r.json())
      .then((r) => !off && setName(r[value]?.name ?? null))
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [value]);

  async function upload(f: File) {
    setBusy(true);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("file", f);
      const res = await fetch("/api/files", { method: "POST", body: fd });
      const r = await res.json();
      if (!res.ok) throw new Error(r.error ?? __("Не удалось загрузить"));
      setName(r.name);
      onChange(r.id);
    } catch (e) {
      setErr(__((e as Error).message));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="field file-field">
      <span>{label}</span>
      <div className="file-box">
        {value && name ? (
          <a href={`/files/${value}`} className="file-link">
            📎 {name}
          </a>
        ) : (
          <span className="muted">{__("нет файла")}</span>
        )}
        <button type="button" className="btn sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? __("Загружаю…") : value ? __("Заменить") : __("Загрузить")}
        </button>
        {value && (
          <button type="button" className="btn sm" disabled={busy} onClick={() => onChange(null)}>
            {__("Убрать")}
          </button>
        )}
      </div>
      {hint && <small className="muted">{__(hint)}</small>}
      <input ref={input} type="file" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      {err && <em>{err}</em>}
    </div>
  );
}
