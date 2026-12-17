"use client";
import { useEffect, useRef, useState } from "react";
import { __ } from "@/core/i18n/admin";
import { sendForm } from "./upload";

/** Поле «файл» в формах админки: загрузка в /api/files, ссылка на скачивание. value - id файла. */
export default function FileField({ label, value, onChange, hint }: { label: string; value: string | null; onChange: (id: string | null) => void; hint?: string }) {
  const [name, setName] = useState<string | null>(null);
  // false - ничего не грузится, число - сколько ушло (0..1)
  const [busy, setBusy] = useState<number | false>(false);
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
    setBusy(0);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("file", f);
      const { ok, data: r } = await sendForm<{ id: string; name: string; error?: string }>("/api/files", fd, (d) => setBusy(d), __("Нет связи с сервером"));
      if (!ok) throw new Error(r.error ?? __("Не удалось загрузить"));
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
        <button type="button" className="btn sm" disabled={busy !== false} onClick={() => input.current?.click()}>
          {busy !== false ? (busy < 1 ? __("Загружаю {0}%", { 0: Math.round(busy * 100) }) : __("Обрабатываю…")) : value ? __("Заменить") : __("Загрузить")}
        </button>
        {value && (
          <button type="button" className="btn sm" disabled={busy !== false} onClick={() => onChange(null)}>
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
