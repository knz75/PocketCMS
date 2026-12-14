import "server-only";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Файл настроек сервера - как wp-config.php в WordPress.
 * Его пишет мастер установки (шаг "База данных"); руками править не нужно.
 * Переменные окружения DATABASE_URL / SECRETS_KEY, если заданы, важнее файла
 * (для Docker и опытных админов).
 */
export interface ServerConfig {
  database_url?: string;
  /** true - встроенная база в data/pgdata (режим "попробовать на этом компьютере") */
  embedded?: boolean;
  secrets_key?: string;
}

export function dataDir(): string {
  return process.env.CMS_DATA_DIR?.trim() || path.join(process.cwd(), "data");
}

function configPath(): string {
  return path.join(dataDir(), "config.json");
}

// Файл читается один раз и держится в памяти; writeConfig обновляет кэш.
const g = globalThis as unknown as { __cmsConfig?: ServerConfig };

export function readConfig(): ServerConfig {
  if (!g.__cmsConfig) {
    try {
      g.__cmsConfig = JSON.parse(fs.readFileSync(configPath(), "utf8")) as ServerConfig;
    } catch {
      return {}; // файла ещё нет - не кэшируем, мастер установки его создаст
    }
  }
  return g.__cmsConfig!;
}

export function writeConfig(patch: ServerConfig) {
  const next = { ...readConfig(), ...patch };
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = configPath() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, configPath());
  g.__cmsConfig = next;
}

const envVal = (n: string) => process.env[n]?.trim() || undefined;

export function databaseUrl(): string | undefined {
  const fromEnv = envVal("DATABASE_URL");
  if (fromEnv) return fromEnv;
  const cfg = readConfig();
  if (!cfg.embedded) return cfg.database_url;
  const g2 = globalThis as unknown as { __embUrl?: string; __embStart?: Promise<string> };
  if (!g2.__embUrl) {
    // Встроенная база ещё стартует (обычно её запускает instrumentation при старте сервера).
    if (!g2.__embStart) void import("./embedded").then((m) => m.startEmbedded()).catch((e) => console.error("[db]", e));
    throw new Error("База запускается - обновите страницу через пару секунд");
  }
  return g2.__embUrl;
}

export function isEmbedded(): boolean {
  return !envVal("DATABASE_URL") && !!readConfig().embedded;
}

export function databaseFromEnv(): boolean {
  return !!envVal("DATABASE_URL");
}

/**
 * Ключ шифрования секретов. Если его нет нигде - создаётся один раз и сохраняется в файл.
 * Существующий ключ никогда не перезаписывается: иначе сохранённые ключи ИИ не расшифруются.
 */
export function secretsKey(): string {
  const fromEnv = envVal("SECRETS_KEY");
  if (fromEnv) return fromEnv;
  const saved = readConfig().secrets_key;
  if (saved) return saved;
  const created = crypto.randomBytes(32).toString("base64");
  writeConfig({ secrets_key: created });
  return created;
}
