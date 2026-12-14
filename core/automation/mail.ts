import "server-only";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { registerSource, SourceError, type Incoming, type SourceRow } from "./sources";

/**
 * Входящая почта (IMAP): каждое новое письмо - запись в блоке. Первый источник на «разъёме» источников.
 * Читаются только письма, пришедшие после подключения (старая почта не заливается в блок).
 * Письмо не помечается прочитанным и не удаляется - ящик остаётся как был.
 */
const PER_RUN = 20;
const MAX_MAIL = 25 * 1024 * 1024;
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

function client(config: Record<string, unknown>, pass: string | null) {
  const host = String(config.host ?? "").trim().toLowerCase();
  if (!HOST.test(host)) throw new SourceError("Адрес сервера - например imap.gmail.com");
  if (!pass) throw new SourceError("Введите пароль");
  const port = Number(config.port) || 993;
  return new ImapFlow({
    host,
    port,
    secure: port === 993,
    auth: { user: String(config.user ?? ""), pass },
    logger: false,
    socketTimeout: 60_000,
    greetingTimeout: 15_000,
    connectionTimeout: 15_000,
  });
}

function why(e: unknown): SourceError {
  if (e instanceof SourceError) return e;
  const x = e as { authenticationFailed?: boolean; code?: string; responseText?: string };
  if (x?.authenticationFailed) return new SourceError("Неверный логин или пароль (для Gmail - пароль приложения)");
  if (x?.code === "ENOTFOUND") return new SourceError("Сервер не найден");
  if (x?.code === "ECONNREFUSED" || x?.code === "ETIMEDOUT") return new SourceError("Сервер не отвечает (проверьте порт: обычно 993)");
  return new SourceError("Не удалось подключиться к почте");
}

async function connect(config: Record<string, unknown>, pass: string | null) {
  const c = client(config, pass);
  c.on("error", () => {}); // обрыв соединения - не роняет сервер
  try {
    await c.connect();
  } catch (e) {
    throw why(e);
  }
  return c;
}

registerSource({
  kind: "mail",
  label: "Входящая почта",
  fields: [
    { key: "host", label: "Сервер IMAP", type: "text", placeholder: "imap.gmail.com" },
    { key: "port", label: "Порт", type: "number", placeholder: "993" },
    { key: "user", label: "Логин", type: "text", placeholder: "you@example.com" },
    { key: "password", label: "Пароль", type: "password" },
  ],
  values: [
    { key: "subject", label: "Тема" },
    { key: "from", label: "От кого (e-mail)" },
    { key: "name", label: "Имя отправителя" },
    { key: "text", label: "Текст письма" },
    { key: "date", label: "Дата" },
  ],
  async check(config, pass) {
    const c = await connect(config, pass);
    await c.logout().catch(() => {});
  },
  async poll(src: SourceRow, pass) {
    const c = await connect(src.config, pass);
    const items: Incoming[] = [];
    const state = { ...src.state };
    try {
      const box = await c.mailboxOpen("INBOX", { readOnly: true });
      const validity = String(box.uidValidity);
      // Первый раз (или ящик пересоздан) - запомнить, где сейчас конец, и читать только новые.
      if (state.validity !== validity || typeof state.last_uid !== "number") {
        return { items, state: { validity, last_uid: Math.max(0, Number(box.uidNext) - 1) } };
      }
      const from = (state.last_uid as number) + 1;
      if (Number(box.uidNext) <= from) return { items, state };
      let last = state.last_uid as number;
      for await (const m of c.fetch(`${from}:*`, { uid: true, size: true, source: true }, { uid: true })) {
        if (m.uid < from) continue; // «N:*» отдаёт последнее письмо, даже если новых нет
        last = Math.max(last, m.uid);
        if (!m.source || (m.size ?? 0) > MAX_MAIL) continue;
        const p = await simpleParser(m.source);
        const addr = p.from?.value?.[0];
        items.push({
          values: {
            subject: (p.subject ?? "").trim() || "(без темы)",
            from: addr?.address ?? "",
            name: addr?.name ?? "",
            text: (p.text ?? "").trim().slice(0, 20000),
            date: p.date ? p.date.toISOString().slice(0, 10) : "",
          },
          files: p.attachments.filter((a) => a.contentDisposition !== "inline" || !a.contentType.startsWith("image/")).map((a) => ({ name: a.filename || "file", bytes: a.content })),
        });
        if (items.length >= PER_RUN) break;
      }
      state.last_uid = last;
      return { items, state };
    } catch (e) {
      throw why(e);
    } finally {
      await c.logout().catch(() => {});
    }
  },
});
