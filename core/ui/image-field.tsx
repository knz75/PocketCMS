"use client";
import { useEffect, useRef, useState } from "react";
import { __ } from "@/core/i18n/admin";

/**
 * Поле "картинка" для форм админки (общий элемент ядра: тема, страницы, товары).
 * value - id картинки в таблице media; загрузка идёт в /api/media.
 */
export default function ImageField({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: string | null;
  onChange: (id: string | null) => void;
  hint?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!value) {
      setUrl(null);
      return;
    }
    let off = false;
    fetch(`/api/media?id=${value}`)
      .then((r) => r.json())
      .then((r) => {
        if (!off) setUrl(r.url ?? null);
      })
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
      const res = await fetch("/api/media", { method: "POST", body: fd });
      const r = await res.json();
      if (!res.ok) throw new Error(r.error ?? __("Не удалось загрузить"));
      setUrl(r.url);
      onChange(r.id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="field image-field">
      <span>{label}</span>
      <div className="image-box">
        {url ? <img src={url} alt="" /> : <div className="image-empty">{__("нет картинки")}</div>}
        <div className="image-actions">
          <button type="button" className="btn sm" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? __("Загружаю…") : url ? __("Заменить") : __("Загрузить")}
          </button>
          {url && (
            <button type="button" className="btn sm" disabled={busy} onClick={() => (onChange(null), setUrl(null))}>
              {__("Убрать")}
            </button>
          )}
          {hint && <small className="muted">{hint}</small>}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        hidden
        onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
      />
      {err && <em>{err}</em>}
    </div>
  );
}
