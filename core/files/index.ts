import "server-only";
import { canUseBlock, type AuthUser } from "../auth";
import { sql } from "../db/pg";

/**
 * Файлы - общая часть ядра, как картинки: поле «файл» в записях, вложения писем, файлы из форм сайта.
 * Содержимое лежит в базе (таблица files). Отдаются только на скачивание (/files/<id>):
 * браузер их не открывает как страницу, поэтому файл не может выполнить код на сайте.
 */
export const MAX_FILE = 10 * 1024 * 1024;

export type FileSource = "admin" | "site" | "mail" | "webhook";

export interface FileInfo {
  id: string;
  name: string;
  size: number;
  mime: string;
}

// Тип - по содержимому, а не только по имени: exe, переименованный в .pdf, не пройдёт.
const ZIP = (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
const OLE = (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
// Текст в любой кодировке (CSV из Excel бывает в windows-1251): главное - без нулевых байтов, как у программ.
const TEXT = (b: Buffer) => !b.subarray(0, 8192).includes(0);

const KINDS: Record<string, { mime: string; test: (b: Buffer) => boolean }> = {
  pdf: { mime: "application/pdf", test: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", test: ZIP },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", test: ZIP },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", test: ZIP },
  odt: { mime: "application/vnd.oasis.opendocument.text", test: ZIP },
  ods: { mime: "application/vnd.oasis.opendocument.spreadsheet", test: ZIP },
  zip: { mime: "application/zip", test: ZIP },
  xls: { mime: "application/vnd.ms-excel", test: OLE },
  doc: { mime: "application/msword", test: OLE },
  csv: { mime: "text/csv", test: TEXT },
  txt: { mime: "text/plain", test: TEXT },
  jpg: { mime: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { mime: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  png: { mime: "image/png", test: (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) },
  webp: { mime: "image/webp", test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
};
export const FILE_EXTS = Object.keys(KINDS);

export class FileError extends Error {}

/** Имя файла без путей и опасных символов. */
export function safeName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f<>:"|?*]+/g, "").replace(/\s+/g, " ").trim().slice(-120);
  return clean || "file";
}

/** Проверить файл: размер, тип по имени и содержимому. */
export function checkFile(bytes: Buffer, name: string): { name: string; mime: string; ext: string } {
  if (!bytes.length) throw new FileError("Пустой файл");
  if (bytes.length > MAX_FILE) throw new FileError("Файл больше 10 МБ");
  const n = safeName(name);
  const ext = n.includes(".") ? n.split(".").pop()!.toLowerCase() : "";
  const kind = KINDS[ext];
  if (!kind) throw new FileError("Такой тип файла не принимается: нужен PDF, Word, Excel, CSV, текст, архив ZIP или картинка");
  if (!kind.test(bytes)) throw new FileError("Содержимое файла не совпадает с его типом");
  return { name: n, mime: kind.mime, ext };
}

export async function saveFile(bytes: Buffer, name: string, source: FileSource = "admin", uploadedBy: string | null = null): Promise<FileInfo> {
  const c = checkFile(bytes, name);
  const [r] = await sql()`
    insert into files (name, mime, size, data, source, uploaded_by) values (${c.name}, ${c.mime}, ${bytes.length}, ${bytes}, ${source}, ${uploadedBy})
    returning id`;
  return { id: r.id as string, name: c.name, size: bytes.length, mime: c.mime };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Имя и размер по id (для списков и страниц). Неизвестные id пропускаются. */
export async function fileInfos(ids: (string | null | undefined)[]): Promise<Record<string, FileInfo>> {
  const list = [...new Set(ids.filter((x): x is string => !!x && UUID.test(x)))];
  if (!list.length) return {};
  const rows = await sql()`select id, name, size, mime from files where id = any(${list}::uuid[])`;
  return Object.fromEntries(rows.map((r) => [r.id as string, { id: r.id as string, name: r.name as string, size: r.size as number, mime: r.mime as string }]));
}

export async function readFile(id: string): Promise<(FileInfo & { data: Buffer; source: FileSource }) | null> {
  if (!UUID.test(id)) return null;
  const [r] = await sql()`select id, name, size, mime, data, source from files where id = ${id}`;
  if (!r) return null;
  return { id: r.id as string, name: r.name as string, size: r.size as number, mime: r.mime as string, source: r.source as FileSource, data: Buffer.from(r.data as Uint8Array) };
}

/**
 * Можно ли скачать без входа: файл стоит в открытом поле опубликованной записи блока, у которого есть страницы на сайте.
 * Файлы из заявок, писем и скрытых полей видит только персонал.
 */
export async function isPublicFile(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const blocks = await sql()`select id, spec from blocks where kind = 'declarative' and status = 'active' and spec is not null`;
  for (const b of blocks) {
    const spec = b.spec as { fields: { key: string; type: string; public?: boolean }[]; site?: unknown };
    // Только блоки со страницами на сайте: файлы из заявок (блок без страниц) видит один персонал.
    if (!spec.site) continue;
    for (const f of spec.fields.filter((x) => x.type === "file" && x.public !== false)) {
      const [hit] = await sql()`select 1 from block_records where block_id = ${b.id} and status = 'published' and data->>${f.key} = ${id} limit 1`;
      if (hit) return true;
    }
  }
  return false;
}

/** Блоки, в записях которых стоит файл. */
export async function fileBlocks(id: string): Promise<string[]> {
  if (!UUID.test(id)) return [];
  const rows = await sql()`
    select distinct r.block_id from block_records r
    where exists (select 1 from jsonb_each_text(r.data) e where e.value = ${id})`;
  return rows.map((r) => r.block_id as string);
}

/**
 * Может ли сотрудник открыть файл: как и записи - только из блоков, к которым у него есть доступ.
 * Файл ещё не в записи (только что загружен в форму) - видит тот, кто загрузил. Владелец - всё.
 */
export async function staffCanSeeFile(u: AuthUser, id: string): Promise<boolean> {
  if (u.role === "admin") return true;
  const blocks = await fileBlocks(id);
  if (blocks.length) return blocks.some((b) => canUseBlock(u, b, false));
  const [f] = await sql()`select uploaded_by from files where id = ${id}`;
  return !!f && f.uploaded_by === u.id;
}

/** Файлы, которые посетитель загрузил в форму, но заявку не отправил, - удалить через сутки. */
export async function cleanupOrphans(): Promise<number> {
  const r = await sql()`
    delete from files f where f.source = 'site' and f.created_at < now() - interval '1 day'
      and not exists (select 1 from block_records r, jsonb_each_text(r.data) e where e.value = f.id::text)`;
  return r.count;
}

export const humanSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
