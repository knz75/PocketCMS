"use client";
import { useEffect, useRef, useState } from "react";
import { __ } from "@/core/i18n/admin";
import { sendForm } from "./upload";

/**
 * Поле «звук» для форм админки (секция «Аудио»). value - id в таблице media, как у картинок;
 * загрузка в /api/media с kind=audio. Рядом - плеер, чтобы сразу послушать.
 */
export default function AudioField({ label, value, onChange }: { label: string; value: string | null; onChange: (id: string | null) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  // false - ничего не грузится, число - сколько ушло (0..1)
  const [busy, setBusy] = useState<number | false>(false);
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
      .then((r) => !off && setUrl(r.url ?? null))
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
      fd.append("kind", "audio");
      const { ok, data: r } = await sendForm<{ id: string; url: string; error?: string }>("/api/media", fd, (d) => setBusy(d), __("Нет связи с сервером"));
      if (!ok) throw new Error(r.error ?? __("Не удалось загрузить"));
      setUrl(r.url);
      onChange(r.id);
    } catch (e) {
      setErr(__((e as Error).message));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="field audio-field">
      <span>{label}</span>
      <div className="audio-box">
        {url ? <audio src={url} controls preload="none" /> : <div className="image-empty audio-none">{__("нет звука")}</div>}
        <div className="image-actions">
          <button type="button" className="btn sm" disabled={busy !== false} onClick={() => input.current?.click()}>
            {busy !== false ? (busy < 1 ? __("Загружаю {0}%", { 0: Math.round(busy * 100) }) : __("Обрабатываю…")) : url ? __("Заменить") : __("Загрузить")}
          </button>
          {url && (
            <button type="button" className="btn sm" disabled={busy !== false} onClick={() => (onChange(null), setUrl(null))}>
              {__("Убрать")}
            </button>
          )}
          <small className="muted">{__("MP3, M4A, OGG или WAV, до 8 МБ")}</small>
        </div>
      </div>
      <input ref={input} type="file" accept="audio/mpeg,audio/mp4,audio/ogg,audio/wav,.mp3,.m4a,.ogg,.wav" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      {err && <em>{err}</em>}
    </div>
  );
}
