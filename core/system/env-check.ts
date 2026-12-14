import "server-only";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { dataDir } from "../db/config";

/**
 * Проверка сервера перед установкой - как «Требования» у WordPress.
 * Общая для любого хостинга: смотрит на то, что видно изнутри (версия Node.js, память, диск, переменные),
 * а не подстраивается под конкретные хостинги. Требования - в docs/requirements.md.
 */
export interface EnvItem {
  level: "ok" | "warn" | "error";
  /** Текст-шаблон для перевода ({a}, {b} - из vars). */
  text: string;
  /** Что сделать (необязательно). */
  hint?: string;
  vars?: Record<string, string | number>;
}

export const MIN_NODE = 22;
export const MIN_MEMORY_MB = 512;

// Хостинги, о которых заранее известно, что диск стирается при каждом перезапуске.
// Только предупреждение; то же самое можно сказать переменной CMS_EPHEMERAL_DISK=1.
const EPHEMERAL_MARKERS = ["RENDER", "DYNO", "K_SERVICE", "RAILWAY_ENVIRONMENT", "KOYEB_APP_NAME"];

const env = (n: string) => process.env[n]?.trim() || "";

export function ephemeralDisk(): boolean {
  return env("CMS_EPHEMERAL_DISK") === "1" || EPHEMERAL_MARKERS.some((m) => env(m));
}

function memoryMb(): number {
  const p = process as unknown as { constrainedMemory?: () => number };
  const limit = p.constrainedMemory?.() ?? 0; // лимит контейнера (Docker), если он есть
  const total = os.totalmem();
  return Math.round((limit > 0 && limit < total ? limit : total) / 1024 / 1024);
}

function writable(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `.write-test-${process.pid}`);
    fs.writeFileSync(f, "1");
    fs.rmSync(f);
    return true;
  } catch {
    return false;
  }
}

export function checkEnvironment(): EnvItem[] {
  const out: EnvItem[] = [];
  const major = Number(process.versions.node.split(".")[0]);
  out.push(
    major >= MIN_NODE
      ? { level: "ok", text: "Node.js {v}", vars: { v: process.versions.node } }
      : { level: "error", text: "Нужен Node.js {min} или новее, на сервере {v}", vars: { min: MIN_NODE, v: process.versions.node }, hint: "Выберите новую версию Node.js в панели хостинга" },
  );
  const mem = memoryMb();
  out.push(
    mem >= MIN_MEMORY_MB
      ? { level: "ok", text: "Память: {mem} МБ", vars: { mem } }
      : { level: "warn", text: "Памяти {mem} МБ - нужно от {min} МБ, сайт может работать медленно или падать", vars: { mem, min: MIN_MEMORY_MB } },
  );
  const hasDb = !!env("DATABASE_URL");
  const ephemeral = ephemeralDisk();
  if (!writable(dataDir())) {
    out.push({
      level: hasDb ? "warn" : "error",
      text: "Папка данных {dir} недоступна для записи",
      vars: { dir: dataDir() },
      hint: hasDb ? "Сайт будет работать, но без автокопий на диске" : "Укажите базу PostgreSQL переменной DATABASE_URL или папку с правом записи переменной CMS_DATA_DIR",
    });
  } else out.push({ level: "ok", text: "Папка данных доступна для записи" });
  if (ephemeral) {
    if (!hasDb)
      out.push({
        level: "error",
        text: "Этот хостинг стирает диск при каждом перезапуске - встроенная база пропадёт вместе с сайтом",
        hint: "Подключите PostgreSQL (бесплатно: Neon, Supabase) и укажите строку подключения в переменной DATABASE_URL",
      });
    if (!env("SECRETS_KEY"))
      out.push({
        level: "warn",
        text: "Не задан ключ шифрования SECRETS_KEY - после перезапуска сохранённые ключи ИИ, Telegram и оплат перестанут читаться",
        hint: "Добавьте переменную SECRETS_KEY, например такую: {key}",
        vars: { key: crypto.randomBytes(32).toString("base64") },
      });
  }
  return out;
}
