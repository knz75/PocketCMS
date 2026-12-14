import "server-only";
import { sql } from "../db/pg";
import { publish } from "../bus";
import type { BlockSpec, SpecField } from "./spec";
import { cleanData, listRecords, resolveRefs, saveRecord } from "./records";

// Таблицы: выгрузка записей блока в CSV для Excel и загрузка из CSV.
// Excel в Европе открывает CSV с разделителем «;», поэтому выгружаем так, в UTF-8 с BOM.

export const MAX_CSV_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 5000;
const STATUS_COL = "Статус";

/** Защита от формул: значение, начинающееся с = + - @, Excel выполнил бы как формулу. */
function safeCell(s: string): string {
  const v = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const columns = (s: BlockSpec) => s.fields.filter((f) => f.type !== "image" && f.type !== "file");

function cellOut(f: SpecField, v: unknown, refs: Record<string, { title: string }>): string {
  if (v === null || v === undefined || v === "") return f.type === "checkbox" ? "нет" : "";
  if (f.type === "checkbox") return v ? "да" : "нет";
  if (f.type === "ref") return refs[String(v)]?.title ?? "";
  if (f.type === "number") return String(v).replace(".", ",");
  return String(v);
}

export async function exportCsv(spec: BlockSpec): Promise<string> {
  const rows = await listRecords(spec);
  const refs = await resolveRefs(spec, rows.map((r) => r.data));
  const cols = columns(spec);
  const head = [...cols.map((f) => f.label), ...(spec.statuses ? [STATUS_COL] : [])];
  const lines = [head.map(safeCell).join(";")];
  for (const r of rows) {
    const cells = cols.map((f) => cellOut(f, r.data[f.key], refs));
    if (spec.statuses) cells.push(spec.statuses.find((x) => x.key === r.stage)?.label ?? "");
    lines.push(cells.map(safeCell).join(";"));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

// ---------- чтение ----------

/** Байты файла -> текст. Excel сохраняет «CSV» то в UTF-8, то в кодировке Windows (1251 - кириллица, 1250 - польский). */
export function decodeCsv(bytes: Buffer): string {
  const utf = new TextDecoder("utf-8", { fatal: true });
  try {
    return utf.decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    const cyr = new TextDecoder("windows-1251").decode(bytes);
    const pl = new TextDecoder("windows-1250").decode(bytes);
    const score = (s: string, re: RegExp) => (s.match(re) ?? []).length;
    return score(cyr, /[а-яё]/gi) > score(pl, /[a-ząćęłńóśźż]/gi) ? cyr : pl;
  }
}

/** Разбор CSV (кавычки, переносы строк внутри кавычек). Разделитель - ; , или табуляция, по первой строке. */
export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const count = (c: string) => first.split(c).length - 1;
  const sep = [";", "\t", ","].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");

function numberIn(s: string): string {
  let t = s.replace(/[\s\u00a0]/g, "").replace(/[^\d,.\-]/g, "");
  if (t.includes(",") && t.includes(".")) t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else t = t.replace(",", ".");
  return /\d/.test(t) ? t : s; // не число - пусть проверка скажет «нужно число»
}

function dateIn(s: string): string {
  const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s.trim());
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : s.trim();
}

export interface ImportRow {
  line: number;
  title: string;
  errors: string[];
  duplicate: boolean;
}
export interface ImportPlan {
  columns: { header: string; field: string | null; label: string | null }[];
  rows: ImportRow[];
  ok: number;
  bad: number;
  duplicates: number;
  total: number;
}

export type ImportResult = { ok: true; plan: ImportPlan; added: number } | { ok: false; error: string; code?: "no_title" };
export interface ImportOpts {
  commit?: boolean;
  skipDuplicates?: boolean;
  /** Колонка (по номеру) -> ключ поля, "_status" или null. Нет - по совпадению названий. */
  mapping?: (string | null)[];
}

/** Разобрать CSV и проверить каждую строку. commit - сохранить годные. */
export async function importCsv(spec: BlockSpec, text: string, opts: ImportOpts = {}): Promise<ImportResult> {
  return importTable(spec, parseCsv(text), opts);
}

/** Таблица (из CSV или Excel) -> проверка строк; commit - сохранить годные. */
export async function importTable(spec: BlockSpec, table: string[][], opts: ImportOpts = {}): Promise<ImportResult> {
  if (table.length < 2) return { ok: false, error: "В таблице нет строк с данными (первая строка - названия колонок)" };
  if (table.length - 1 > MAX_ROWS) return { ok: false, error: `Не больше ${MAX_ROWS} строк за раз` };
  const header = table[0];
  const byName = new Map<string, SpecField>();
  for (const f of spec.fields) {
    if (f.type === "image" || f.type === "file") continue;
    byName.set(norm(f.label), f);
    byName.set(norm(f.key), f);
  }
  const map = opts.mapping;
  const statusIdx = !spec.statuses ? -1 : map ? map.indexOf("_status") : header.findIndex((h) => norm(h) === norm(STATUS_COL));
  const used = new Set<string>();
  const columns = header.map((h, i) => {
    const f = map ? [...byName.values()].find((x) => x.key === map[i]) : byName.get(norm(h));
    if (!f || used.has(f.key) || i === statusIdx) return { header: h, field: null, label: i === statusIdx ? STATUS_COL : null };
    used.add(f.key);
    return { header: h, field: f.key, label: f.label };
  });
  if (!used.has(spec.title_field)) {
    const t = spec.fields.find((f) => f.key === spec.title_field)!;
    return { ok: false, code: "no_title", error: `Нет колонки «${t.label}» - без неё записи не создать. Названия колонок должны совпадать с полями блока.` };
  }

  // Связи: название записи -> id.
  const refMaps = new Map<string, Map<string, string>>();
  for (const f of spec.fields.filter((x) => x.type === "ref" && used.has(x.key))) {
    const [blk] = await sql()`select spec from blocks where id = ${f.ref!}`;
    const t = blk?.spec as BlockSpec | undefined;
    const m = new Map<string, string>();
    if (t) for (const r of await sql()`select id, data->>${t.title_field} as title from block_records where block_id = ${t.id}`) m.set(norm(String(r.title ?? "")), r.id as string);
    refMaps.set(f.key, m);
  }
  const existing = new Set(
    (await sql()`select data->>${spec.title_field} as t from block_records where block_id = ${spec.id}`).map((r) => norm(String(r.t ?? "")))
  );
  const seen = new Set<string>();

  const rows: ImportRow[] = [];
  const good: { data: Record<string, unknown>; stage?: string }[] = [];
  for (let li = 1; li < table.length; li++) {
    const cells = table[li];
    const errors: string[] = [];
    const data: Record<string, unknown> = {};
    columns.forEach((c, i) => {
      if (!c.field) return;
      const f = spec.fields.find((x) => x.key === c.field)!;
      let v = (cells[i] ?? "").trim();
      if (/^'[=+\-@]/.test(v)) v = v.slice(1);
      if (v === "") return;
      if (f.type === "number") data[f.key] = numberIn(v);
      else if (f.type === "checkbox") data[f.key] = ["да", "yes", "tak", "true", "1", "+", "x", "v"].includes(norm(v));
      else if (f.type === "date") data[f.key] = dateIn(v);
      else if (f.type === "select") data[f.key] = f.options!.find((o) => norm(o) === norm(v)) ?? v;
      else if (f.type === "ref") {
        const id = refMaps.get(f.key)?.get(norm(v));
        if (id) data[f.key] = id;
        else errors.push(`${f.label}: «${v}» не найдено`);
      } else data[f.key] = v;
    });
    let stage: string | undefined;
    if (statusIdx >= 0 && (cells[statusIdx] ?? "").trim()) {
      const v = norm(cells[statusIdx]);
      const st = spec.statuses!.find((s) => norm(s.label) === v || norm(s.key) === v);
      if (st) stage = st.key;
      else errors.push(`Статус: «${cells[statusIdx].trim()}» - такого нет`);
    }
    // Те же проверки, что при сохранении из админки.
    for (const f of spec.fields) {
      if (f.type === "image" || f.type === "file" || f.type === "ref") continue;
      const v = data[f.key];
      if (f.required && (v === undefined || v === "")) {
        errors.push(`${f.label}: пусто`);
        continue;
      }
      if (v === undefined) continue;
      const { errors: fe } = cleanData({ ...spec, fields: [{ ...f, required: false }] }, { [f.key]: v });
      for (const e of fe) errors.push(`${f.label}: ${e.message.toLowerCase()}`);
    }
    const title = String(data[spec.title_field] ?? "").trim();
    const key = norm(title);
    const duplicate = !!title && (existing.has(key) || seen.has(key));
    seen.add(key);
    rows.push({ line: li + 1, title, errors, duplicate });
    if (!errors.length && !(duplicate && opts.skipDuplicates !== false)) good.push({ data, stage });
  }

  let added = 0;
  if (opts.commit) {
    for (const g of good) {
      const r = await saveRecord(spec, { data: g.data, stage: g.stage }, { quiet: true });
      if (r.ok) added++;
    }
    if (added) await publish(`${spec.id}.imported`, { count: added });
  }
  const bad = rows.filter((r) => r.errors.length).length;
  return {
    ok: true,
    added,
    plan: { columns, rows: rows.slice(0, 200), ok: good.length, bad, duplicates: rows.filter((r) => r.duplicate).length, total: rows.length },
  };
}
