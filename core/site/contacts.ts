// Контакты сайта: одно место для всего, по чему клиенты связываются с владельцем.
// Вписываются один раз (Настройки → Настройки сайта) и сами появляются в подвале, шапке,
// секции «Контакты», плавающей кнопке и в кнопках «Связаться» (ссылки contact:<вид>).
// Мессенджеры - для всего мира, а не только Telegram: WhatsApp, Messenger, Viber, Signal, LINE…
// Модуль без серверных зависимостей: им пользуются и сайт, и редактор в админке.

export type ContactKind =
  | "phone"
  | "whatsapp"
  | "telegram"
  | "messenger"
  | "viber"
  | "signal"
  | "line"
  | "email"
  | "instagram"
  | "facebook"
  | "tiktok"
  | "youtube"
  | "linkedin"
  | "x";

export interface ContactDef {
  kind: ContactKind;
  label: string;
  /** подпись кнопки «Написать в …» */
  action: string;
  placeholder: string;
  hint?: string;
  color: string;
  /** можно писать / звонить (кнопки «Связаться») или только соцсеть (подвал) */
  chat: boolean;
}

export const CONTACT_KINDS: ContactDef[] = [
  { kind: "phone", label: "Телефон", action: "Позвонить", placeholder: "+48 600 000 000", color: "#16a34a", chat: true },
  { kind: "whatsapp", label: "WhatsApp", action: "Написать в WhatsApp", placeholder: "+48 600 000 000", hint: "номер с кодом страны", color: "#25d366", chat: true },
  { kind: "telegram", label: "Telegram", action: "Написать в Telegram", placeholder: "@username", color: "#229ed9", chat: true },
  { kind: "messenger", label: "Messenger", action: "Написать в Messenger", placeholder: "имя страницы Facebook", color: "#0084ff", chat: true },
  { kind: "viber", label: "Viber", action: "Написать в Viber", placeholder: "+48 600 000 000", color: "#7360f2", chat: true },
  { kind: "signal", label: "Signal", action: "Написать в Signal", placeholder: "+48 600 000 000", color: "#3a76f0", chat: true },
  { kind: "line", label: "LINE", action: "Написать в LINE", placeholder: "LINE ID", color: "#06c755", chat: true },
  { kind: "email", label: "E-mail", action: "Написать письмо", placeholder: "info@example.com", color: "#64748b", chat: true },
  { kind: "instagram", label: "Instagram", action: "Instagram", placeholder: "@username", color: "#e1306c", chat: false },
  { kind: "facebook", label: "Facebook", action: "Facebook", placeholder: "имя страницы или ссылка", color: "#1877f2", chat: false },
  { kind: "tiktok", label: "TikTok", action: "TikTok", placeholder: "@username", color: "#111111", chat: false },
  { kind: "youtube", label: "YouTube", action: "YouTube", placeholder: "@канал или ссылка", color: "#ff0000", chat: false },
  { kind: "linkedin", label: "LinkedIn", action: "LinkedIn", placeholder: "ссылка на профиль или компанию", color: "#0a66c2", chat: false },
  { kind: "x", label: "X (Twitter)", action: "X", placeholder: "@username", color: "#111111", chat: false },
];

export const contactDef = (k: unknown) => CONTACT_KINDS.find((d) => d.kind === k);

export interface SiteContacts {
  values: Partial<Record<ContactKind, string>>;
  address?: string;
  hours?: string;
}

export const EMPTY_CONTACTS: SiteContacts = { values: {} };

const digits = (v: string) => v.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
const handle = (v: string) =>
  v
    .trim()
    .replace(/^https?:\/\/[^/]+\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");
const isUrl = (v: string) => /^https:\/\/[^\s<>"']+$/i.test(v);

/** Проверить значение контакта. Возвращает очищенное значение или текст ошибки. */
export function checkContact(kind: ContactKind, raw: string): { value: string } | { error: string } {
  const v = raw.trim().slice(0, 200);
  const label = contactDef(kind)?.label ?? kind;
  if (!v) return { value: "" };
  switch (kind) {
    case "phone":
    case "whatsapp":
    case "viber":
    case "signal": {
      const d = digits(v).replace(/^\+/, "");
      if (d.length < 7 || d.length > 15) return { error: `${label}: нужен номер с кодом страны, например +48 600 000 000` };
      return { value: v.replace(/[^\d+()\s-]/g, "").trim() };
    }
    case "email":
      return /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(v) ? { value: v } : { error: "E-mail: адрес вида name@example.com" };
    default: {
      if (isUrl(v)) return { value: v };
      const h = handle(v);
      return /^[\w.\-]{2,80}$/u.test(h) ? { value: h } : { error: `${label}: имя пользователя (без пробелов) или ссылка https://…` };
    }
  }
}

/** Ссылка, по которой посетитель свяжется. null - не заполнено. */
export function contactHref(kind: ContactKind, value: string | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  const num = digits(v).replace(/^\+/, "");
  const h = handle(v);
  const url = isUrl(v);
  switch (kind) {
    case "phone":
      return `tel:+${num}`;
    case "whatsapp":
      return `https://wa.me/${num}`;
    case "viber":
      return `viber://chat?number=%2B${num}`;
    case "signal":
      return `https://signal.me/#p/+${num}`;
    case "email":
      return `mailto:${v}`;
    case "telegram":
      return url ? v : `https://t.me/${h}`;
    case "messenger":
      return url ? v : `https://m.me/${h}`;
    case "line":
      return url ? v : `https://line.me/R/ti/p/~${h}`;
    case "instagram":
      return url ? v : `https://instagram.com/${h}`;
    case "facebook":
      return url ? v : `https://facebook.com/${h}`;
    case "tiktok":
      return url ? v : `https://www.tiktok.com/@${h}`;
    case "youtube":
      return url ? v : `https://www.youtube.com/@${h}`;
    case "linkedin":
      return url ? v : `https://www.linkedin.com/in/${h}`;
    case "x":
      return url ? v : `https://x.com/${h}`;
  }
}

/** Как показать значение на сайте (номер как есть, @username для соцсетей). */
export function contactText(kind: ContactKind, value: string): string {
  if (["phone", "whatsapp", "viber", "signal", "email"].includes(kind)) return value;
  return isUrl(value) ? value.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "") : `@${handle(value)}`;
}

/** Очистить контакты (из формы, от ИИ, из базы). Ошибки - для формы; неверные значения отбрасываются. */
export function cleanContacts(raw: unknown): { contacts: SiteContacts; errors: string[] } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const vals = (r.values && typeof r.values === "object" ? r.values : {}) as Record<string, unknown>;
  const errors: string[] = [];
  const values: SiteContacts["values"] = {};
  for (const d of CONTACT_KINDS) {
    if (typeof vals[d.kind] !== "string") continue;
    const c = checkContact(d.kind, vals[d.kind] as string);
    if ("error" in c) errors.push(c.error);
    else if (c.value) values[d.kind] = c.value;
  }
  const text = (k: string, max: number) => (typeof r[k] === "string" ? (r[k] as string).trim().slice(0, max) : "");
  const out: SiteContacts = { values };
  if (text("address", 300)) out.address = text("address", 300);
  if (text("hours", 200)) out.hours = text("hours", 200);
  return { contacts: out, errors };
}

/** Заполненные контакты по порядку списка. */
export function filledContacts(c: SiteContacts): { def: ContactDef; value: string; href: string }[] {
  return CONTACT_KINDS.flatMap((def) => {
    const value = c.values[def.kind];
    const href = contactHref(def.kind, value);
    return value && href ? [{ def, value, href }] : [];
  });
}

/** Простые значки (свои, не логотипы): трубка, конверт, облачко сообщения, камера и т.д. viewBox 0 0 24 24. */
export const CONTACT_ICON: Record<ContactKind, string> = {
  phone: "M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z",
  whatsapp: "M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5 13.6c-.2.6-1.2 1.2-1.7 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.7-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.1z",
  telegram: "M21.5 3.6 2.9 10.8c-1.3.5-1.2 1.2-.2 1.5l4.7 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.4l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.6c.3-1.3-.5-1.8-1.3-1.5zM9.6 13.9l8.6-5.4c.4-.3.8-.1.5.2l-7.1 6.4-.3 3.2z",
  messenger: "M12 2C6.4 2 2 6.1 2 11.3c0 2.9 1.4 5.5 3.7 7.2V22l3.4-1.9c.9.3 1.9.4 2.9.4 5.6 0 10-4.1 10-9.3S17.6 2 12 2zm1 12.5-2.5-2.7-5 2.7 5.5-5.8 2.6 2.7 4.9-2.7z",
  viber: "M12 2C6.5 2 3 5 3 10.5c0 3 1 5.2 3 6.5V21l3-2.3c1 .2 2 .3 3 .3 5.5 0 9-3 9-8.5S17.5 2 12 2zm3.6 12.4c-.4.5-1.1.9-1.7.7-2.5-.9-4.6-2.9-5.6-5.4-.2-.6.2-1.3.7-1.7.3-.2.7-.2 1 0l1 1.2c.2.3.2.7-.1 1l-.3.3c.5 1.1 1.4 2 2.5 2.5l.3-.3c.3-.3.7-.3 1-.1l1.2 1c.2.2.2.6 0 .8z",
  signal: "M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z",
  line: "M12 3C6.5 3 2 6.6 2 11c0 4 3.5 7.3 8.3 7.9.3.1.8.2.9.5.1.3.1.7 0 1l-.1.9c0 .3-.2 1 .9.6 1.1-.5 6-3.6 8.2-6.1 1.2-1.4 1.8-2.9 1.8-4.8C22 6.6 17.5 3 12 3z",
  email: "M3 5h18c.6 0 1 .4 1 1v12c0 .6-.4 1-1 1H3c-.6 0-1-.4-1-1V6c0-.6.4-1 1-1zm9 7.2L4 7v1.6l8 5 8-5V7z",
  instagram: "M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm5 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6zm5.5-3.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z",
  facebook: "M14 8V6.5c0-.8.2-1.3 1.4-1.3H17V2.1A21 21 0 0 0 14.6 2C12.2 2 10.6 3.4 10.6 6.1V8H8v3.3h2.6V22H14V11.3h2.7L17 8z",
  tiktok: "M16.5 2h-3.2v13.2a2.8 2.8 0 1 1-2-2.7V9.2a6 6 0 1 0 5.2 6V8.6a7.6 7.6 0 0 0 4.5 1.4V6.8c-2.5 0-4.5-2-4.5-4.8z",
  youtube: "M21.6 7.2a2.6 2.6 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.6 2.6 0 0 0 2.4 7.2 27 27 0 0 0 2 12a27 27 0 0 0 .4 4.8 2.6 2.6 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.6 2.6 0 0 0 1.8-1.8A27 27 0 0 0 22 12a27 27 0 0 0-.4-4.8zM10 15V9l5.2 3z",
  linkedin: "M4 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM2.3 8.5h3.5V21H2.3zm5.7 0h3.3v1.7c.5-.9 1.7-2 3.6-2 3.8 0 4.5 2.5 4.5 5.8V21h-3.5v-6.2c0-1.5 0-3.3-2-3.3s-2.4 1.6-2.4 3.2V21H8z",
  x: "M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.3-8.3L2 3h6.3l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z",
};
