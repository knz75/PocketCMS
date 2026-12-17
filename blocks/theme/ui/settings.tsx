"use client";
import { __ } from "@/core/i18n/admin";
import { useEffect, useRef, useState } from "react";
import { CONTACT_KINDS } from "@/core/site/contacts";
import ImageField from "@/core/ui/image-field";
import LivePreview from "@/core/ui/live-preview";
import History from "@/core/ui/history";
import { FONTS, THEMES, TOKEN_SPEC, isColor, resolveTokens, type ThemeTokens } from "../themes";

interface Config {
  theme: string;
  tokens: Partial<ThemeTokens>;
  logo: string | null;
  footer: string;
  announcement: string;
  /** кнопка связи в шапке и круглая кнопка в углу (сами контакты - в «Настройках сайта») */
  contact_header?: string | null;
  contact_float?: string | null;
}

async function act<T>(name: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/blocks/theme/action/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

/** Мини-картинка набора: фон, заголовок его шрифтом, кнопка главным цветом. */
function Mini({ t }: { t: ThemeTokens }) {
  const font = FONTS.find((f) => f.id === t.head_font)!.css;
  return (
    <div className="th-mini2" style={{ background: t.bg, color: t.text, borderRadius: Math.min(t.radius, 12) }}>
      <div style={{ fontFamily: font, fontWeight: t.head_weight, textTransform: t.head_upper ? "uppercase" : "none" }}>{__("Аа")}</div>
      <div className="th-mini2-row">
        <i style={{ background: t.accent, borderRadius: t.button === "pill" ? 99 : Math.min(t.radius, 6), ...(t.button === "outline" ? { background: "transparent", border: `2px solid ${t.accent}` } : {}) }} />
        <b style={{ background: t.alt }} />
        <b style={{ background: t.dark }} />
      </div>
    </div>
  );
}

/** Уменьшить скриншот перед отправкой ИИ: до 1400 px по большей стороне, JPEG. */
async function shrink(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1400 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

type Msg = { role: "user" | "assistant"; content: string; image?: string };

/** ИИ-помощник оформления: меняет только настройки темы в форме, сохраняет человек. */
function ThemeAi({ config, onConfig }: { config: Config; onConfig: (c: Config) => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<Config | null>(null);
  const file = useRef<HTMLInputElement>(null);

  async function send() {
    if (busy || (!text.trim() && !image)) return;
    const mine: Msg = { role: "user", content: text.trim() || __("Сделай оформление как на скриншоте"), image: image ?? undefined };
    setMsgs((m) => [...m, mine]);
    setText("");
    setImage(null);
    setBusy(true);
    try {
      const r = await act<{ reply: string; config: Config; changed: number }>("ai", {
        message: mine.content,
        image: mine.image,
        config,
        history: msgs.map(({ role, content }) => ({ role, content })),
      });
      setMsgs((m) => [...m, { role: "assistant", content: r.reply }]);
      if (r.changed) {
        setUndo(config);
        onConfig({ ...r.config, contact_header: config.contact_header, contact_float: config.contact_float });
      }
    } catch (e) {
      setMsgs((m) => [...m, { role: "assistant", content: "⚠ " + (e as Error).message }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tai">
      <div className="tai-h">
        <b>{__("ИИ-помощник оформления")}</b>
        <small className="muted">{__("Меняет только вид сайта: цвета, шрифты, отступы, шапку. Тексты и разделы не трогает.")}</small>
      </div>
      {!msgs.length && (
        <div className="tai-hints">
          {[__("Сделай отступы чуть больше, а главный цвет бирюзовый"), __("Хочу тёмный стильный сайт с золотом"), __("Шрифт заголовков построже, кнопки капсулами")].map((h) => (
            <button key={h} type="button" className="chip" onClick={() => setText(h)}>
              {h}
            </button>
          ))}
          <button type="button" className="chip" onClick={() => file.current?.click()}>
            {__("📷 Скриншот сайта, который нравится → «сделай такой же»")}
          </button>
        </div>
      )}
      <div className="tai-msgs">
        {msgs.map((m, i) => (
          <div key={i} className={`tai-msg ${m.role}`}>
            {m.image && <img src={m.image} alt="" />}
            {m.content}
          </div>
        ))}
        {busy && <div className="tai-msg assistant muted">{__("Подбираю оформление…")}</div>}
      </div>
      {undo && !busy && (
        <div className="tai-undo">
          {__("Изменения справа в предпросмотре. Нравится - нажмите «Сохранить».")}{" "}
          <button type="button" className="link" onClick={() => (onConfig(undo), setUndo(null))}>
            {__("Вернуть как было")}
          </button>
        </div>
      )}
      {image && (
        <div className="tai-att">
          <img src={image} alt="" />
          <button type="button" className="link" onClick={() => setImage(null)}>
            {__("убрать")}
          </button>
        </div>
      )}
      <div className="tai-in">
        <textarea
          rows={2}
          value={text}
          placeholder={__("Например: сделай шапку тёмной и заголовки крупнее")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), send())}
        />
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) setImage(await shrink(f));
            e.target.value = "";
          }}
        />
        <button type="button" className="btn" title={__("Приложить скриншот")} onClick={() => file.current?.click()}>
          📷
        </button>
        <button type="button" className="btn primary" disabled={busy || (!text.trim() && !image)} onClick={send}>
          {__("Отправить")}
        </button>
      </div>
    </div>
  );
}

function TokenInput({ k, t, set }: { k: keyof ThemeTokens; t: ThemeTokens; set: (k: keyof ThemeTokens, v: unknown) => void }) {
  const s = TOKEN_SPEC[k];
  const v = t[k];
  if (s.kind === "color")
    return (
      <label className="tok color">
        <input type="color" value={v as string} onChange={(e) => set(k, e.target.value)} />
        <span>{__(s.label)}</span>
        <input className="hex" value={v as string} onChange={(e) => isColor(e.target.value) && set(k, e.target.value)} />
      </label>
    );
  if (s.kind === "font")
    return (
      <label className="tok">
        <span>{__(s.label)}</span>
        <select value={v as string} onChange={(e) => set(k, e.target.value)} style={{ fontFamily: FONTS.find((f) => f.id === v)?.css }}>
          {FONTS.map((f) => (
            <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>
              {__(f.title)} - {f.kind}
            </option>
          ))}
        </select>
      </label>
    );
  if (s.kind === "range")
    return (
      <label className="tok">
        <span>
          {__(s.label)} <b>{String(v)}{__(s.unit)}</b>
        </span>
        <input type="range" min={s.min} max={s.max} step={s.step} value={v as number} onChange={(e) => set(k, Number(e.target.value))} />
      </label>
    );
  if (s.kind === "bool")
    return (
      <label className="tok check">
        <input type="checkbox" checked={v as boolean} onChange={(e) => set(k, e.target.checked)} /> {__(s.label)}
      </label>
    );
  return (
    <div className="tok">
      <span>{__(s.label)}</span>
      <div className="seg">
        {s.options.map((o) => (
          <button key={o.v} type="button" className={v === o.v ? "on" : ""} onClick={() => set(k, o.v)}>
            {__(o.label)}
          </button>
        ))}
      </div>
    </div>
  );
}

const GROUPS: { title: string; keys: (keyof ThemeTokens)[] }[] = [
  { title: "Цвета", keys: ["accent", "bg", "text", "alt", "dark"] },
  { title: "Шрифты", keys: ["head_font", "body_font", "head_weight", "head_scale", "head_upper"] },
  { title: "Формы и отступы", keys: ["radius", "button", "space", "width"] },
  { title: "Шапка и подвал", keys: ["header", "header_bg", "sticky", "footer_dark"] },
];

export default function ThemeSettings() {
  const [c, setC] = useState<Config | null>(null);
  // заполненные в «Настройках сайта» телефон и мессенджеры - для кнопок связи
  const [chats, setChats] = useState<string[]>([]);
  const [saved, setSaved] = useState<Config | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // ?open=<группа> - сразу открыть нужную группу настроек (ссылки из других мест админки).
  const [open, setOpen] = useState<string>(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("open")) || __("Цвета"));
  const [url, setUrl] = useState<string | null>(null);
  const token = useRef<string | undefined>(undefined);

  const [reload, setReload] = useState(0);
  useEffect(() => {
    act<Config & { contact_options?: string[] }>("get").then(({ contact_options, ...r }) => (setChats(contact_options ?? []), setC(r), setSaved(r)));
  }, [reload]);

  // Любое изменение -> черновик на сервер -> предпросмотр перерисовывается (с задержкой, чтобы не дёргать на каждый шаг ползунка).
  useEffect(() => {
    if (!c) return;
    const id = setTimeout(() => {
      act<{ token: string }>("preview", { config: c, token: token.current })
        .then((r) => {
          token.current = r.token;
          setUrl(`/?theme_draft=${r.token}&v=${Date.now()}`);
        })
        .catch(() => {});
    }, 350);
    return () => clearTimeout(id);
  }, [c]);

  if (!c) return <div className="pad muted">{__("Загрузка…")}</div>;
  const t = resolveTokens(c.theme, c.tokens);
  const dirty = JSON.stringify(c) !== JSON.stringify(saved);
  const set = (k: keyof ThemeTokens, v: unknown) => setC({ ...c, tokens: { ...c.tokens, [k]: v } });

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await act("save", c);
      setSaved(c);
      setMsg({ ok: true, text: __("Сохранено - сайт уже в новом виде.") });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="theme-ed">
      <div className="theme-ed-side">
        <ThemeAi config={c} onConfig={setC} />

        <section className="acc open">
          <h4>{__("Готовый стиль")}</h4>
          <div className="theme-grid">
            {THEMES.map((x) => (
              <button key={x.id} type="button" className={`theme-tile ${c.theme === x.id ? "sel" : ""}`} onClick={() => setC({ ...c, theme: x.id, tokens: {} })} title={x.description}>
                <Mini t={x.tokens} />
                <b>{__(x.title)}</b>
              </button>
            ))}
          </div>
          {Object.keys(c.tokens).length > 0 && (
            <button type="button" className="link small" onClick={() => setC({ ...c, tokens: {} })}>
              {__("Сбросить мои правки к стилю «")}{THEMES.find((x) => x.id === c.theme)?.title}»
            </button>
          )}
        </section>

        {GROUPS.map((g) => (
          <section key={g.title} className={`acc ${open === g.title ? "open" : ""}`}>
            <h4 onClick={() => setOpen(open === g.title ? "" : g.title)}>
              {__(g.title)}
              <span>{open === g.title ? "−" : "+"}</span>
            </h4>
            {open === g.title && (
              <div className="acc-body">
                {g.keys.map((k) => (
                  <TokenInput key={k} k={k} t={t} set={set} />
                ))}
                {g.title === "Шапка и подвал" && (
                  <>
                    <QuickContact label={__("Кнопка связи в шапке")} value={c.contact_header} chats={chats} onChange={(v) => setC({ ...c, contact_header: v })} />
                    <QuickContact label={__("Круглая кнопка в углу экрана")} value={c.contact_float} chats={chats} onChange={(v) => setC({ ...c, contact_float: v })} />
                    <small className="muted">
                      {__("Телефон и мессенджеры вписываются в")}{" "}<a href="/admin/site">{__("Настройках сайта")}</a>.
                    </small>
                  </>
                )}
              </div>
            )}
          </section>
        ))}

        <section className={`acc ${open === "brand" ? "open" : ""}`}>
          <h4 onClick={() => setOpen(open === "brand" ? "" : "brand")}>
            {__("Логотип, объявление, подвал")}<span>{open === "brand" ? "−" : "+"}</span>
          </h4>
          {open === "brand" && (
            <div className="acc-body">
              <ImageField label={__("Логотип")} value={c.logo} onChange={(logo) => setC({ ...c, logo })} hint={__("Лучше PNG с прозрачным фоном")} />
              <label className="field">
                <span>{__("Строка над шапкой (пусто - нет)")}</span>
                <input value={c.announcement} maxLength={160} onChange={(e) => setC({ ...c, announcement: e.target.value })} placeholder={__("Бесплатная доставка от 200 zł")} />
              </label>
              <label className="field">
                <span>{__("Текст в подвале: пара слов о вас, реквизиты (телефон и адрес - в «Настройках сайта»)")}</span>
                <textarea rows={3} value={c.footer} maxLength={600} onChange={(e) => setC({ ...c, footer: e.target.value })} placeholder={__("Мастерская ручной работы с 2010 года.\nNIP 000-000-00-00")} />
              </label>
            </div>
          )}
        </section>

        <div className="theme-ed-save">
          {msg && <div className={msg.ok ? "note" : "err"}>{msg.text}</div>}
          <div className="btns">
            <History kind="theme" refId="theme" onRestored={() => (setMsg({ ok: true, text: __("Версия возвращена.") }), setReload((n) => n + 1))} />
            {dirty && (
              <button type="button" className="btn" onClick={() => setC(saved)}>
                {__("Отменить")}
              </button>
            )}
            <button className="btn primary" disabled={busy || !dirty} onClick={save}>
              {busy ? __("Сохраняю…") : dirty ? __("Сохранить") : __("Сохранено")}
            </button>
          </div>
        </div>
      </div>
      <LivePreview
        url={url}
        toolbar={
          <a className="btn sm" href="/" target="_blank">
            {__("Открыть сайт ↗")}
          </a>
        }
      />
    </div>
  );
}

/** Выбор кнопки связи: только из заполненных в «Настройках сайта». */
function QuickContact({ label, value, chats, onChange }: { label: string; value?: string | null; chats: string[]; onChange: (v: string | null) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{__("Нет")}</option>
        {CONTACT_KINDS.filter((d) => d.chat && (chats.includes(d.kind) || d.kind === value)).map((d) => (
          <option key={d.kind} value={d.kind}>
            {__(d.action)}
          </option>
        ))}
      </select>
    </label>
  );
}
