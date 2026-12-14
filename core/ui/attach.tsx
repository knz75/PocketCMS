"use client";
import { useRef, useState } from "react";
import { __ } from "@/core/i18n/admin";

/**
 * Вложения в чат с ИИ: скрепка, вставка скриншота (Ctrl+V) и перетаскивание файла.
 * Файлы уходят вместе с сообщением (base64), сервер их читает (core/attach).
 */
export const ATTACH_ACCEPT = "image/*,.pdf,.xlsx,.xlsm,.csv,.tsv,.txt,.docx,.odt,.zip";
const MAX_TOTAL = 15 * 1024 * 1024;

export interface AttachPayload {
  name: string;
  data: string;
}

export function useAttachments() {
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const add = (list: FileList | File[] | null | undefined) => {
    if (!list) return;
    const added = Array.from(list);
    // От текущего списка, а не от снимка: вставка и выбор файла подряд не теряют друг друга.
    setFiles((prev) => {
      const next = [...prev, ...added].slice(0, 5);
      if (next.reduce((n, f) => n + f.size, 0) > MAX_TOTAL) {
        setError(__("Вместе больше 15 МБ"));
        return prev;
      }
      setError(null);
      return next;
    });
  };
  const payload = async (): Promise<AttachPayload[]> =>
    Promise.all(
      files.map(async (f) => {
        const buf = new Uint8Array(await f.arrayBuffer());
        let bin = "";
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        return { name: f.name || "screenshot.png", data: btoa(bin) };
      })
    );
  /** Для textarea: вставка картинки из буфера и перетаскивание файлов. */
  const bind = {
    onPaste: (e: React.ClipboardEvent) => {
      const imgs = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
      if (imgs.length) {
        e.preventDefault();
        add(imgs.map((f, i) => new File([f], f.name && f.name !== "image.png" ? f.name : `screenshot${imgs.length > 1 ? `-${i + 1}` : ""}.png`, { type: f.type })));
      }
    },
    onDragOver: (e: React.DragEvent) => e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      add(e.dataTransfer.files);
    },
  };
  return { files, error, add, remove: (i: number) => setFiles((f) => f.filter((_, j) => j !== i)), clear: () => setFiles([]), payload, bind };
}

/** Скрепка и список приложенных файлов. */
export function AttachBar({ a, disabled }: { a: ReturnType<typeof useAttachments>; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="attach-bar">
      <button type="button" className="btn sm attach-btn" title={__("Приложить файл: скриншот, фото, PDF, Excel, Word, CSV, ZIP")} aria-label={__("Приложить файл")} disabled={disabled} onClick={() => input.current?.click()}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21.4 11.1l-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8" />
        </svg>
      </button>
      {a.files.map((f, i) => (
        <span key={i} className="attach-chip">
          {f.name || __("скриншот")}
          <button type="button" aria-label={__("Убрать")} onClick={() => a.remove(i)}>
            ×
          </button>
        </span>
      ))}
      {a.error && <em className="err-text">{a.error}</em>}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={ATTACH_ACCEPT}
        onChange={(e) => {
          a.add(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
