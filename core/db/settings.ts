import "server-only";
import { sql } from "./pg";
import { readConfig } from "./config";

export type Settings = {
  project_name?: string;
  /** короткое описание сайта: подзаголовок, описание для поисковиков */
  tagline?: string;
  currency?: string;
  language?: string;
  /** Другие языки сайта (кроме основного): /en/..., /de/... - тексты переводятся в «Переводах» */
  languages?: string[];
  install_done?: boolean;
  llm?: Record<string, unknown>;
  /** Каналы уведомлений (без паролей - они в secrets) */
  notify?: NotifySettings;
  /** Последний перенос на сервер (без пароля - он не хранится) */
  deploy?: DeploySettings;
  /** Способы оплаты и оплата в блоках (ключ Stripe - в secrets) */
  payments?: PaymentSettings;
  /** Контакты сайта для посетителей (core/site/contacts.ts) */
  contacts?: unknown;
  /** Язык сообщений владельцу (уведомления): язык админки того, кто их настраивал */
  notify_lang?: "ru" | "en";
  /** Свои надписи сайта по языкам: { de: { form_send: "Absenden" } } (core/site/i18n.ts) */
  site_strings?: Record<string, Record<string, string>>;
};

export interface PaymentSettings {
  paypal?: { email: string; sandbox?: boolean };
  transfer?: { name: string; iban?: string | null; bank?: string | null; blik_phone?: string | null; note?: string | null };
  stripe?: { mode: "test" | "live"; account?: string | null; webhook?: boolean };
  /** Оплата в блоках: откуда брать сумму и что отметить после оплаты */
  blocks?: Record<string, BlockPay>;
}

export interface BlockPay {
  /** Числовое поле записи - сумма по умолчанию для ссылки на оплату */
  amount_field?: string | null;
  /** Галочка, которая ставится после оплаты */
  paid_field?: string | null;
  /** Статус, в который переходит запись после оплаты */
  paid_stage?: string | null;
  /** Предоплата после формы на сайте, в минимальных единицах (гроши). null - без оплаты */
  form_amount?: number | null;
}

export interface DeploySettings {
  host: string;
  port: number;
  user: string;
  domain: string | null;
  /** Отпечаток ключа сервера: при подмене сервера подключение будет отклонено */
  fingerprint?: string;
  last_at?: string;
  last_ok?: boolean;
}

export interface NotifySettings {
  telegram_bot?: string;
  telegram_chat?: string;
  email?: { host: string; port: number; user: string; from: string };
}

export async function getSettings(): Promise<Settings> {
  const rows = await sql()`select key, value from settings`;
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Settings;
}

export async function setSetting(key: keyof Settings, value: unknown) {
  await sql()`
    insert into settings (key, value) values (${key}, ${sql().json(value as never)})
    on conflict (key) do update set value = excluded.value`;
}

/**
 * Установлена ли система. База ещё не подключена или ещё нет таблицы settings - false.
 * Прочие ошибки базы (сеть, перегрузка) пробрасываются: иначе временный сбой
 * открыл бы инсталлятор на уже установленной системе.
 */
export async function isInstalled(): Promise<boolean> {
  const cfg = readConfig();
  if (!process.env.DATABASE_URL?.trim() && !cfg.database_url && !cfg.embedded) return false;
  if (cfg.embedded && !process.env.DATABASE_URL?.trim()) await (await import("./embedded")).startEmbedded();
  try {
    const rows = await sql()`select value from settings where key = 'install_done'`;
    return rows[0]?.value === true;
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return false; // undefined_table
    throw e;
  }
}
