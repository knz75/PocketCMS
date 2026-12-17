import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { sql } from "../db/pg";
import { dataDir } from "../db/config";

/**
 * Картинки и звук - общая часть ядра: картинками пользуются тема (логотип), страницы, товары;
 * звук - секция «Аудио» на страницах.
 * Запись - в таблице media, содержимое - в media_data (база переживает перезапуск на любом хостинге),
 * копия на диске data/uploads - быстрый кэш. Блоки хранят только id.
 */
export const MAX_UPLOAD = 8 * 1024 * 1024;

export type MediaKind = "image" | "audio";

const KINDS: { ext: string; mime: string; kind: MediaKind; test: (b: Buffer) => boolean }[] = [
  { ext: "jpg", mime: "image/jpeg", kind: "image", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: "png", mime: "image/png", kind: "image", test: (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) },
  { ext: "gif", mime: "image/gif", kind: "image", test: (b) => b.subarray(0, 4).toString("latin1") === "GIF8" },
  { ext: "webp", mime: "image/webp", kind: "image", test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  // MP3: тег ID3 или сразу кадр (11 бит синхронизации)
  { ext: "mp3", mime: "audio/mpeg", kind: "audio", test: (b) => b.subarray(0, 3).toString("latin1") === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
  { ext: "m4a", mime: "audio/mp4", kind: "audio", test: (b) => b.subarray(4, 8).toString("latin1") === "ftyp" && /^(M4A |M4B |mp42|isom)$/.test(b.subarray(8, 12).toString("latin1")) },
  { ext: "ogg", mime: "audio/ogg", kind: "audio", test: (b) => b.subarray(0, 4).toString("latin1") === "OggS" },
  { ext: "wav", mime: "audio/wav", kind: "audio", test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WAVE" },
];

/** Тип загрузки по содержимому (не по имени): null - не картинка (или не звук). */
export function detectMedia(bytes: Buffer, kind: MediaKind = "image") {
  return KINDS.find((k) => k.kind === kind && k.test(bytes)) ?? null;
}
export const MEDIA_MIME: Record<string, string> = Object.fromEntries(KINDS.map((k) => [k.ext, k.mime]));

export const uploadsDir = () => path.join(dataDir(), "uploads");
export const mediaUrl = (file: string) => `/media/${file}`;
export const FILE_RE = /^[0-9a-f]{32}\.(jpg|png|gif|webp|mp3|m4a|ogg|wav)$/;

export interface MediaItem {
  id: string;
  url: string;
}

/** Сохранить картинку или звук. Тип определяется по содержимому, а не по имени файла (SVG и прочее не принимаются). */
export async function saveUpload(bytes: Buffer, originalName: string, want: MediaKind = "image"): Promise<MediaItem> {
  if (bytes.length > MAX_UPLOAD) throw new Error("Файл больше 8 МБ");
  const kind = detectMedia(bytes, want);
  if (!kind) throw new Error(want === "audio" ? "Нужен звук MP3, M4A, OGG или WAV" : "Нужна картинка JPG, PNG, WEBP или GIF");
  const file = `${crypto.randomBytes(16).toString("hex")}.${kind.ext}`;
  await sql()`insert into media_data (file, data) values (${file}, ${bytes}) on conflict (file) do nothing`;
  await cacheWrite(file, bytes);
  const [row] = await sql()`
    insert into media (file, mime, size, original_name)
    values (${file}, ${kind.mime}, ${bytes.length}, ${originalName.slice(0, 200)})
    returning id`;
  return { id: row.id as string, url: mediaUrl(file) };
}

async function cacheWrite(file: string, bytes: Buffer) {
  try {
    await fs.mkdir(uploadsDir(), { recursive: true });
    await fs.writeFile(path.join(uploadsDir(), file), bytes);
  } catch {
    /* диска может не быть или он только для чтения - картинка всё равно в базе */
  }
}

/** Содержимое картинки: с диска (кэш), иначе из базы - и снова в кэш. null - такой нет. */
export async function readUpload(file: string): Promise<Buffer | null> {
  if (!FILE_RE.test(file)) return null;
  try {
    return await fs.readFile(path.join(uploadsDir(), file));
  } catch {
    /* кэша нет - из базы */
  }
  const [r] = await sql()`select data from media_data where file = ${file}`.catch(() => []);
  if (!r) return null;
  const bytes = Buffer.from(r.data as Uint8Array);
  await cacheWrite(file, bytes);
  return bytes;
}

/** Картинки, загруженные до v1.13 (только на диске), - в базу. Вызывается при старте; повторно ничего не делает. */
export async function syncUploadsToDb(): Promise<number> {
  const rows = await sql()`select m.file from media m left join media_data d on d.file = m.file where d.file is null`;
  let n = 0;
  for (const r of rows) {
    const file = String(r.file);
    if (!FILE_RE.test(file)) continue;
    try {
      const bytes = await fs.readFile(path.join(uploadsDir(), file));
      await sql()`insert into media_data (file, data) values (${file}, ${bytes}) on conflict (file) do nothing`;
      n++;
    } catch {
      /* файла нет - нечего переносить */
    }
  }
  return n;
}

/** URL картинок по id (для витрины и форм). Неизвестные id пропускаются. */
export async function mediaUrls(ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const list = [...new Set(ids.filter((x): x is string => !!x && /^[0-9a-f-]{36}$/i.test(x)))];
  if (!list.length) return {};
  const rows = await sql()`select id, file from media where id = any(${list}::uuid[])`;
  return Object.fromEntries(rows.map((r) => [r.id, mediaUrl(r.file)]));
}

export async function mediaUrl1(id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  return (await mediaUrls([id]))[id] ?? null;
}
