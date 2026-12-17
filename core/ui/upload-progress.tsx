"use client";
import { __ } from "@/core/i18n/admin";
import { fileSize } from "./upload";

/**
 * Что происходит с файлом: имя и размер, полоска и одна строка - «Загружаю 45%»,
 * потом то, что делает сервер («Проверяю копию…»). Пока сервер работает, полоска бежит.
 */
export default function UploadProgress({ file, done, after }: { file: File; done: number; after: string }) {
  const pct = Math.round(done * 100);
  const sent = done >= 1;
  return (
    <div className="upl" role="status" aria-live="polite">
      <div className="upl-top">
        <b>{file.name}</b>
        <span className="muted">{fileSize(file.size, __)}</span>
      </div>
      <div className={`upl-bar ${sent ? "wait" : ""}`}>
        <i style={{ width: `${sent ? 100 : Math.max(3, pct)}%` }} />
      </div>
      <small className="muted">{sent ? after : __("Загружаю {0}%", { 0: pct })}</small>
    </div>
  );
}
