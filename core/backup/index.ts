import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { sql } from "../db/pg";
import { dataDir } from "../db/config";
import { decrypt, encrypt } from "../secrets";
import { FILE_RE, uploadsDir } from "../media";

// Резервная копия: все данные сайта в одном файле .cmsbackup (JSON, сжатый gzip).
// Таблицы берутся из базы как есть, поэтому новые блоки и миграции попадают в копию сами.
// Ключи (ИИ, Telegram, почта) в базе зашифрованы ключом ЭТОГО компьютера; в копию они
// попадают, только если задан пароль копии, и шифруются этим паролем - так копию можно
// восстановить на другом компьютере или сервере.

export const BACKUP_EXT = ".cmsbackup";
const FORMAT = "cms-backup";
/** Не копируются: входы (после восстановления войти заново), служебные таблицы. Ключи - отдельно. */
// media_data - содержимое картинок: в копию оно идёт как uploads (файлы), а не таблицей.
const SKIP = new Set(["sessions", "master_sessions", "schema_migrations", "rules_cursor", "secrets", "media_data"]);
const MAX_UPLOADS = 300 * 1024 * 1024;
export const MAX_BACKUP = 400 * 1024 * 1024;

interface Keys {
  salt: string;
  iv: string;
  tag: string;
  data: string;
}
interface BackupFile {
  format: typeof FORMAT;
  version: 1;
  created_at: string;
  app_version: string | null;
  migrations: string[];
  tables: Record<string, Record<string, unknown>[]>;
  uploads: Record<string, string>;
  keys: Keys | null;
}
interface SecretRow {
  block_id: string | null;
  name: string;
  value: string;
}

export class BackupError extends Error {}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

function appVersion(): string | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")).version ?? null;
  } catch {
    return null;
  }
}

async function tables(): Promise<string[]> {
  const rows = await sql()`
    select table_name from information_schema.tables
    where table_schema = current_schema() and table_type = 'BASE TABLE' order by table_name`;
  return rows.map((r) => r.table_name as string);
}

/** Порядок вставки: сначала таблицы, на которые ссылаются. */
async function insertOrder(list: string[]): Promise<string[]> {
  const fks = await sql()`
    select tc.table_name as child, ccu.table_name as parent
    from information_schema.table_constraints tc
    join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
    where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = current_schema()`;
  const deps = new Map(list.map((t) => [t, new Set<string>()]));
  for (const f of fks) if (f.child !== f.parent && deps.has(f.child) && deps.has(f.parent)) deps.get(f.child)!.add(f.parent);
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (t: string, stack: Set<string>) => {
    if (seen.has(t) || stack.has(t)) return;
    stack.add(t);
    for (const p of deps.get(t) ?? []) visit(p, stack);
    seen.add(t);
    out.push(t);
  };
  for (const t of list) visit(t, new Set());
  return out;
}

function kdf(password: string, salt: Buffer) {
  return crypto.scryptSync(password, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

function sealKeys(rows: SecretRow[], password: string): Keys {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", kdf(password, salt), iv);
  const data = Buffer.concat([c.update(JSON.stringify(rows), "utf8"), c.final()]);
  return { salt: salt.toString("base64"), iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") };
}

function openKeys(k: Keys, password: string): SecretRow[] {
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", kdf(password, Buffer.from(k.salt, "base64")), Buffer.from(k.iv, "base64"));
    d.setAuthTag(Buffer.from(k.tag, "base64"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(k.data, "base64")), d.final()]).toString("utf8"));
  } catch {
    throw new BackupError("Неверный пароль копии");
  }
}

/** Сделать копию. password - включить ключи (зашифрованные этим паролем). */
export async function createBackup(opts: { password?: string | null } = {}): Promise<Buffer> {
  const out: BackupFile = {
    format: FORMAT,
    version: 1,
    created_at: new Date().toISOString(),
    app_version: appVersion(),
    migrations: (await sql()`select name from schema_migrations order by name`).map((r) => r.name as string),
    tables: {},
    uploads: {},
    keys: null,
  };
  for (const t of await tables()) {
    if (SKIP.has(t)) continue;
    // JSON прямо из базы: при восстановлении json_populate_recordset вернёт те же значения.
    const [r] = await sql().unsafe(`select coalesce(json_agg(x), '[]'::json) as rows from ${q(t)} x`);
    out.tables[t] = r.rows as Record<string, unknown>[];
  }
  let total = 0;
  const dir = uploadsDir();
  for (const m of out.tables.media ?? []) {
    const file = String(m.file ?? "");
    if (!FILE_RE.test(file)) continue;
    let bytes: Buffer;
    try {
      bytes = fs.readFileSync(path.join(dir, file));
    } catch {
      // Кэша на диске нет (хостинг стирает диск) - из базы.
      const [r] = await sql()`select data from media_data where file = ${file}`.catch(() => []);
      if (!r) continue; // картинки нет нигде - запись останется, картинка нет
      bytes = Buffer.from(r.data as Uint8Array);
    }
    total += bytes.length;
    if (total > MAX_UPLOADS) throw new BackupError("Картинок больше 300 МБ - такая копия пока не поддерживается");
    out.uploads[file] = bytes.toString("base64");
  }
  if (opts.password) {
    if (opts.password.length < 8) throw new BackupError("Пароль копии - не короче 8 символов");
    const rows = await sql()`select block_id, name, value_encrypted from secrets`;
    const plain: SecretRow[] = [];
    for (const r of rows) {
      try {
        plain.push({ block_id: r.block_id as string | null, name: r.name as string, value: decrypt(r.value_encrypted as string) });
      } catch {
        /* ключ не расшифровывается - пропустить */
      }
    }
    out.keys = sealKeys(plain, opts.password);
  }
  return zlib.gzipSync(Buffer.from(JSON.stringify(out), "utf8"));
}

function parse(buf: Buffer): BackupFile {
  let b: BackupFile;
  try {
    b = JSON.parse(zlib.gunzipSync(buf, { maxOutputLength: 2 * MAX_BACKUP }).toString("utf8"));
  } catch {
    throw new BackupError("Это не файл копии CMS (или он повреждён)");
  }
  if (b?.format !== FORMAT || b.version !== 1 || typeof b.tables !== "object" || !Array.isArray(b.migrations)) {
    throw new BackupError("Это не файл копии CMS (или копия из несовместимой версии)");
  }
  return b;
}

export interface BackupInfo {
  created_at: string;
  app_version: string | null;
  counts: { blocks: number; records: number; pages: number; users: number; media: number };
  has_keys: boolean;
  newer: boolean;
}

/** Что внутри копии - показать перед восстановлением. */
export async function inspectBackup(buf: Buffer): Promise<BackupInfo> {
  const b = parse(buf);
  const have = new Set((await sql()`select name from schema_migrations`).map((r) => r.name as string));
  const n = (t: string) => b.tables[t]?.length ?? 0;
  return {
    created_at: b.created_at,
    app_version: b.app_version,
    counts: { blocks: n("blocks"), records: n("block_records") + n("products"), pages: n("pages"), users: n("users"), media: n("media") },
    has_keys: !!b.keys,
    newer: b.migrations.some((m) => !have.has(m)),
  };
}

/**
 * Восстановить: данные сайта заменяются данными копии целиком (одной транзакцией - при ошибке
 * ничего не меняется). Ключи: из копии, если она с паролем; иначе остаются нынешние.
 * Все входы сбрасываются - войти заново логином и паролем из копии.
 */
export async function restoreBackup(buf: Buffer, password?: string | null): Promise<{ tables: number; rows: number; uploads: number }> {
  const b = parse(buf);
  const have = new Set((await sql()`select name from schema_migrations`).map((r) => r.name as string));
  if (b.migrations.some((m) => !have.has(m))) throw new BackupError("Копия сделана в более новой версии CMS - сначала обновите CMS");
  let keys: SecretRow[] | null = null;
  if (b.keys) {
    if (!password) throw new BackupError("Копия защищена паролем - введите его");
    keys = openKeys(b.keys, password);
  }
  for (const f of Object.keys(b.uploads ?? {})) if (!FILE_RE.test(f)) throw new BackupError("В копии есть файл с недопустимым именем");

  const all = await tables();
  const target = all.filter((t) => !SKIP.has(t));
  const order = await insertOrder(target);
  const cols = new Map<string, Set<string>>();
  for (const r of await sql()`select table_name, column_name from information_schema.columns where table_schema = current_schema()`) {
    if (!cols.has(r.table_name)) cols.set(r.table_name, new Set());
    cols.get(r.table_name)!.add(r.column_name as string);
  }
  const serials = await sql()`
    select table_name, column_name from information_schema.columns
    where table_schema = current_schema() and column_default like 'nextval(%'`;
  // Ключи: новые - зашифровать ключом этого компьютера; иначе сохранить нынешние.
  const secretsAfter: { block_id: string | null; name: string; value_encrypted: string }[] = keys
    ? keys.map((k) => ({ block_id: k.block_id, name: k.name, value_encrypted: encrypt(k.value) }))
    : ((await sql()`select block_id, name, value_encrypted from secrets`) as unknown as { block_id: string | null; name: string; value_encrypted: string }[]);

  let rows = 0;
  let count = 0;
  await sql().begin(async (tx) => {
    await tx.unsafe(`truncate ${[...target, "secrets", "sessions", "master_sessions"].filter((t) => all.includes(t)).map(q).join(", ")} restart identity cascade`);
    for (const t of order) {
      const data = b.tables[t];
      if (!Array.isArray(data) || !data.length) continue;
      const known = cols.get(t)!;
      const use = Object.keys(data[0]).filter((c) => known.has(c));
      if (!use.length) continue;
      const list = use.map(q).join(", ");
      for (let i = 0; i < data.length; i += 500) {
        await tx.unsafe(`insert into ${q(t)} (${list}) select ${list} from json_populate_recordset(null::${q(t)}, $1::json)`, [data.slice(i, i + 500) as never]);
      }
      rows += data.length;
      count++;
    }
    for (const s of serials) {
      if (SKIP.has(s.table_name as string) || !target.includes(s.table_name as string)) continue;
      const t = q(s.table_name as string);
      const c = q(s.column_name as string);
      await tx.unsafe(`select setval(pg_get_serial_sequence('${t.replace(/'/g, "''")}', '${String(s.column_name).replace(/'/g, "''")}'), coalesce(max(${c}), 0) + 1, false) from ${t}`);
    }
    const blockIds = new Set((await tx`select id from blocks`).map((r) => r.id as string));
    for (const s of secretsAfter) {
      if (s.block_id && !blockIds.has(s.block_id)) continue;
      await tx`insert into secrets (block_id, name, value_encrypted) values (${s.block_id}, ${s.name}, ${s.value_encrypted})`;
    }
    // Старые события не должны снова слать уведомления.
    if (all.includes("rules_cursor")) {
      await tx`insert into rules_cursor (id, last_event) select 1, coalesce(max(id), 0) from events
        on conflict (id) do update set last_event = excluded.last_event`;
    }
  });
  const dir = uploadsDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* диска нет - картинки пойдут только в базу */
  }
  let uploads = 0;
  for (const [file, data] of Object.entries(b.uploads ?? {})) {
    if (!FILE_RE.test(file)) continue;
    const bytes = Buffer.from(data, "base64");
    await sql()`insert into media_data (file, data) values (${file}, ${bytes}) on conflict (file) do update set data = excluded.data`;
    const p = path.join(dir, file);
    try {
      if (!fs.existsSync(p)) fs.writeFileSync(p, bytes);
    } catch {
      /* диск только для чтения - картинка в базе */
    }
    uploads++;
  }
  return { tables: count, rows, uploads };
}

// ---------- копии на диске (автокопии и «перед восстановлением») ----------

export const backupsDir = () => path.join(dataDir(), "backups");
export const SAVED_RE = /^(auto|before-restore)-[0-9T-]+\.cmsbackup$/;
const KEEP = 7;

export function listSaved(): { file: string; size: number; created_at: string }[] {
  try {
    return fs
      .readdirSync(backupsDir())
      .filter((f) => SAVED_RE.test(f))
      .map((f) => {
        const st = fs.statSync(path.join(backupsDir(), f));
        return { file: f, size: st.size, created_at: st.mtime.toISOString() };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch {
    return [];
  }
}

export function readSaved(file: string): Buffer {
  if (!SAVED_RE.test(file)) throw new BackupError("Нет такой копии");
  try {
    return fs.readFileSync(path.join(backupsDir(), file));
  } catch {
    throw new BackupError("Нет такой копии");
  }
}

const stamp = () => new Date().toISOString().slice(0, 19).replace(/:/g, "-");

/** Сохранить копию на диск (без ключей - ключи остаются в базе этого компьютера). Старые автокопии сверх 7 удаляются. */
export async function saveCopy(kind: "auto" | "before-restore"): Promise<string> {
  const buf = await createBackup();
  fs.mkdirSync(backupsDir(), { recursive: true });
  const file = `${kind}-${stamp()}${BACKUP_EXT}`;
  const tmp = path.join(backupsDir(), file + ".tmp");
  fs.writeFileSync(tmp, buf, { mode: 0o600 });
  fs.renameSync(tmp, path.join(backupsDir(), file));
  for (const k of ["auto", "before-restore"]) {
    const old = listSaved().filter((s) => s.file.startsWith(k + "-")).slice(KEEP);
    for (const o of old) fs.rmSync(path.join(backupsDir(), o.file), { force: true });
  }
  return file;
}

/** Автокопия раз в сутки (проверка раз в час). */
export async function autoBackupIfDue(): Promise<string | null> {
  const last = listSaved().find((s) => s.file.startsWith("auto-"));
  if (last && Date.now() - new Date(last.created_at).getTime() < 23.5 * 3600_000) return null;
  return saveCopy("auto");
}

const g = globalThis as unknown as { __backupTimer?: unknown };
export function startBackupTimer() {
  if (g.__backupTimer || process.env.BACKUP_AUTO === "0") return;
  const run = () => autoBackupIfDue().catch((e) => console.error("[backup]", e));
  setTimeout(run, 60_000).unref?.();
  const t = setInterval(run, 3600_000);
  (t as { unref?: () => void }).unref?.();
  g.__backupTimer = t;
}
