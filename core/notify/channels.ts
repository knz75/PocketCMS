import "server-only";
import nodemailer from "nodemailer";
import { getSettings, setSetting, type NotifySettings } from "../db/settings";
import { deleteSecret, getSecret, setSecret } from "../secrets";

// Каналы уведомлений: Telegram (бот владельца) и e-mail (его почтовый сервер).
// Токен бота и пароль почты лежат зашифрованными в secrets и в браузер не уходят.

const TG = () => process.env.TELEGRAM_API_BASE || "https://api.telegram.org";
const TOKEN = /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/;
export const CHAT = /^(-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/;
export const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;

export type Channel = "telegram" | "email";

async function notifySettings(): Promise<NotifySettings> {
  return (await getSettings()).notify ?? {};
}
async function saveNotify(patch: Partial<NotifySettings>) {
  const cur = await notifySettings();
  const next = { ...cur, ...patch };
  for (const k of Object.keys(next) as (keyof NotifySettings)[]) if (next[k] === undefined) delete next[k];
  await setSetting("notify", next);
}

/** Что показать в админке: подключено ли, без секретов. */
export async function channelsInfo() {
  const n = await notifySettings();
  return {
    telegram: { connected: !!(await getSecret(null, "telegram_token")), bot: n.telegram_bot ?? null, chat: n.telegram_chat ?? null },
    email: n.email ? { connected: true, host: n.email.host, port: n.email.port, user: n.email.user, from: n.email.from } : { connected: false },
  };
}

/** Ошибка без секретов: адрес запроса содержит токен, в текст он не попадает. */
class SendError extends Error {}

async function tg<T>(token: string, method: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${TG()}/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new SendError("Telegram не отвечает - проверьте интернет на сервере");
  }
  const j = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string; error_code?: number };
  if (j.ok) return j.result as T;
  const d = String(j.description ?? "");
  if (j.error_code === 401 || /unauthorized/i.test(d)) throw new SendError("Telegram не принял токен бота - скопируйте его из @BotFather заново");
  if (/chat not found/i.test(d)) throw new SendError("Чат не найден: напишите боту любое сообщение и выберите чат заново");
  if (/bot was blocked|kicked|not a member/i.test(d)) throw new SendError("Бота удалили из чата или заблокировали");
  if (/webhook/i.test(d)) throw new SendError("У бота включён webhook - найти чат не получится, впишите id чата вручную");
  throw new SendError(`Telegram: ${d.slice(0, 200) || `ошибка ${res.status}`}`);
}

export async function saveTelegram(token: string | null, chat: string | null): Promise<{ ok: boolean; error?: string; bot?: string }> {
  let bot: string | undefined;
  if (token !== null) {
    const t = token.trim();
    if (!TOKEN.test(t)) return { ok: false, error: "Это не похоже на токен бота. Он выглядит так: 123456789:AAF…, его выдаёт @BotFather" };
    try {
      bot = (await tg<{ username: string }>(t, "getMe")).username;
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    await setSecret(null, "telegram_token", t);
  } else if (!(await getSecret(null, "telegram_token"))) return { ok: false, error: "Вставьте токен бота" };
  const c = chat?.trim() || undefined;
  if (c && !CHAT.test(c)) return { ok: false, error: "id чата - число (например 123456789 или -100…) или @имя_канала" };
  await saveNotify({ ...(bot ? { telegram_bot: bot } : {}), telegram_chat: c });
  return { ok: true, bot };
}

export async function removeTelegram() {
  await deleteSecret(null, "telegram_token");
  await saveNotify({ telegram_bot: undefined, telegram_chat: undefined });
}

/** Чаты, которые недавно писали боту: человек пишет боту «привет» - и чат появляется в списке. */
export async function findTelegramChats(): Promise<{ ok: boolean; error?: string; chats?: { id: string; name: string }[] }> {
  const token = await getSecret(null, "telegram_token");
  if (!token) return { ok: false, error: "Сначала подключите бота" };
  try {
    const ups = await tg<{ message?: { chat: Chat }; channel_post?: { chat: Chat }; my_chat_member?: { chat: Chat } }[]>(token, "getUpdates", { limit: 100 });
    const seen = new Map<string, string>();
    for (const u of ups) {
      const c = u.message?.chat ?? u.channel_post?.chat ?? u.my_chat_member?.chat;
      if (c) seen.set(String(c.id), c.title ?? ([c.first_name, c.last_name].filter(Boolean).join(" ") || c.username || String(c.id)));
    }
    return { ok: true, chats: [...seen].map(([id, name]) => ({ id, name })) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
interface Chat {
  id: number;
  title?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export async function saveEmail(b: { host?: unknown; port?: unknown; user?: unknown; password?: unknown; from?: unknown }): Promise<{ ok: boolean; error?: string }> {
  const host = String(b.host ?? "").trim().toLowerCase();
  const port = Math.trunc(Number(b.port) || 587);
  const user = String(b.user ?? "").trim();
  const from = String(b.from ?? "").trim() || user;
  if (!HOST.test(host) || host.length > 200) return { ok: false, error: "Адрес почтового сервера - например smtp.gmail.com (без http://)" };
  if (port < 1 || port > 65535) return { ok: false, error: "Неверный порт: обычно 587 или 465" };
  if (!user) return { ok: false, error: "Укажите логин почты" };
  if (!EMAIL.test(from)) return { ok: false, error: "Укажите адрес отправителя (e-mail)" };
  const pw = typeof b.password === "string" && b.password ? b.password : null;
  if (!pw && !(await getSecret(null, "smtp_password"))) return { ok: false, error: "Укажите пароль почты (для Gmail - пароль приложения)" };
  if (pw) await setSecret(null, "smtp_password", pw);
  await saveNotify({ email: { host, port, user, from } });
  return { ok: true };
}

export async function removeEmail() {
  await deleteSecret(null, "smtp_password");
  await saveNotify({ email: undefined });
}

export interface Message {
  channel: Channel;
  target: string;
  subject: string;
  body: string;
}

/** Отправители. В тестах подменяются, чтобы не ходить в сеть. */
export const senders = {
  async telegram(m: Message) {
    const token = await getSecret(null, "telegram_token");
    if (!token) throw new SendError("Telegram не подключён");
    await tg(token, "sendMessage", { chat_id: m.target, text: m.body.slice(0, 4000), disable_web_page_preview: true });
  },
  async email(m: Message) {
    const n = (await notifySettings()).email;
    const pass = await getSecret(null, "smtp_password");
    if (!n || !pass) throw new SendError("Почта не подключена");
    const t = nodemailer.createTransport({
      host: n.host,
      port: n.port,
      secure: n.port === 465,
      auth: { user: n.user, pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    try {
      await t.sendMail({ from: n.from, to: m.target, subject: m.subject.slice(0, 200), text: m.body });
    } catch (e) {
      const x = e as { code?: string; responseCode?: number; message?: string };
      if (x.code === "EAUTH" || x.responseCode === 535) throw new SendError("Почта не приняла логин или пароль (для Gmail нужен «пароль приложения»)");
      if (x.code === "ECONNECTION" || x.code === "ETIMEDOUT" || x.code === "EDNS" || x.code === "ESOCKET")
        throw new SendError("Не удалось соединиться с почтовым сервером - проверьте адрес и порт");
      throw new SendError(`Почта: ${String(x.message ?? "ошибка").slice(0, 200)}`);
    }
  },
};

export async function send(m: Message): Promise<void> {
  await senders[m.channel](m);
}

/** Пробное сообщение из админки. */
export async function sendTest(channel: Channel, target: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await send({ channel, target, subject: "Проверка уведомлений", body: "✅ Проверка: уведомления с сайта будут приходить сюда." });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof SendError ? e.message : "Не удалось отправить" };
  }
}

export const isSendError = (e: unknown): e is Error => e instanceof SendError;
