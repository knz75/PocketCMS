"use client";
import { __, adminLang } from "@/core/i18n/admin";
import { useCallback, useEffect, useState } from "react";

/** Название правила «Блок: что случилось» - имя блока как есть, остальное переводится. */
const ruleTitle = (t: string) => {
  const i = t.indexOf(": ");
  return i < 0 ? __(t) : `${t.slice(0, i)}: ${__(t.slice(i + 2))}`;
};

type Channel = "telegram" | "email";
interface Info {
  channels: {
    telegram: { connected: boolean; bot: string | null; chat: string | null };
    email: { connected: boolean; host?: string; port?: number; user?: string; from?: string };
  };
  rules: Rule[];
  blocks: { id: string; title: string; active: boolean; form: boolean; statuses: { key: string; label: string }[]; fields: { key: string; label: string; type: string; options?: string[] }[] }[];
  events: { key: string; label: string }[];
  actions: { key: string; label: string }[];
  log: { id: number; status: string; subject: string; channel: string; target: string; attempts: number; error: string | null; created_at: string; next_at: string; rule: string }[];
}
interface Rule {
  id?: string;
  title: string;
  enabled: boolean;
  block_id: string;
  event: string;
  stage: string | null;
  action?: string;
  params?: { delay?: number; stage?: string; field?: string; value?: string | number | boolean | null; subject?: string; instructions?: string; fields?: string[]; only_empty?: boolean; url?: string };
  channel: Channel | "webhook" | "action";
  target: string;
  template: string | null;
  field?: string | null;
  days?: number | null;
}

async function post<T = { ok: boolean; error?: string }>(body: unknown): Promise<T> {
  const res = await fetch("/api/notify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return res.json().catch(() => ({ ok: false, error: __("Ошибка {0}", { 0: res.status }) }));
}

/** Задержка правила: минуты -> «через 3 дн.» */
const DELAYS = [0, 60, 180, 1440, 2880, 4320, 10080, 20160, 43200];
const delayText = (m: number) => (m % 1440 === 0 ? __("через {0} дн.", { 0: m / 1440 }) : __("через {0} ч", { 0: Math.round(m / 60) }));

const STATUS_RU: Record<string, string> = { pending: "ждёт", sending: "отправляется", sent: "отправлено", failed: "не отправлено", skipped: "пропущено" };

/** Уведомления: куда сообщать (Telegram, почта) и о чём (правила по событиям блоков). */
export default function NotifyManager() {
  const [info, setInfo] = useState<Info | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [edit, setEdit] = useState<Rule | null>(null);
  const load = useCallback(() => fetch("/api/notify").then((r) => r.json()).then(setInfo), []);
  useEffect(() => {
    load();
  }, [load]);
  const say = (ok: boolean, text: string) => setNote({ ok, text });

  if (!info) return <main className="install">{__("Загрузка…")}</main>;
  const ch = info.channels;
  const blockTitle = (id: string) => info.blocks.find((b) => b.id === id)?.title ?? id;

  return (
    <main className="install notify-page">
      <h1>{__("Правила")}</h1>
      <p className="muted">{__("Событие → действие: сообщить вам, написать клиенту, сменить статус, заполнить поля с ИИ, отправить в другой сервис.")}</p>
      <div className="hint-box">
        {__("Это связь")}{" "}<b>{__("сайта с вами")}</b>{__(": на самом сайте эти Telegram и почта не показываются. Телефон, WhatsApp, Telegram, Messenger и другие контакты")}{" "}
        <b>{__("для ваших клиентов")}</b>{" "}{__("вписываются в")}{" "}<a href="/admin/site">{__("Настройках сайта")}</a>{__(". Чтобы клиенты могли оставить заявку, добавьте на страницу секцию «Форма» и нажмите там «Создать форму заявки».")}
      </div>
      {note && <div className={note.ok ? "ok" : "err"}>{note.text}</div>}

      <h2>{__("Куда сообщать")}</h2>
      <div className="notify-channels">
        <TelegramCard info={ch.telegram} onDone={load} say={say} />
        <EmailCard info={ch.email} onDone={load} say={say} />
      </div>

      <h2>{__("Правила")}</h2>
      {!info.blocks.length && <p className="muted">{__("Сначала добавьте форму заявки: Страницы → секция «Форма» → «Создать форму заявки».")}</p>}
      {info.rules.length > 0 && (
        <table className="users">
          <tbody>
            {info.rules.map((r) => (
              <tr key={r.id}>
                <td>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      onChange={async (e) => {
                        await post({ op: "rule_toggle", id: r.id, enabled: e.target.checked });
                        load();
                      }}
                    />{" "}
                    <b>{ruleTitle(r.title)}</b>
                  </label>
                  <div className="muted">
                    {blockTitle(r.block_id)} · {__(info.events.find((e) => e.key === r.event)?.label ?? "")}
                    {r.stage ? ` «${info.blocks.find((b) => b.id === r.block_id)?.statuses.find((s) => s.key === r.stage)?.label ?? r.stage}»` : ""} →{" "}
                    {!r.action || r.action === "notify" ? `${r.channel === "telegram" ? "Telegram" : __("почта")} ${r.target}` : __(info.actions.find((a) => a.key === r.action)?.label ?? r.action)}
                    {r.params?.delay ? ` · ${delayText(r.params.delay)}` : ""}
                  </div>
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="btn sm" onClick={() => setEdit(r)}>
                    {__("Изменить")}
                  </button>{" "}
                  <button
                    className="btn sm danger"
                    onClick={async () => {
                      if (!confirm(__("Удалить правило «{0}»?", { 0: ruleTitle(r.title) }))) return;
                      await post({ op: "rule_delete", id: r.id });
                      load();
                    }}
                  >
                    {__("Удалить")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {info.blocks.length > 0 && !edit && (
        <button
          className="btn primary"
          onClick={() => {
            const b = info.blocks.find((x) => x.form) ?? info.blocks[0];
            const channel: Channel = ch.telegram.connected || !ch.email.connected ? "telegram" : "email";
            setEdit({
              title: "",
              enabled: true,
              block_id: b.id,
              event: b.form ? "created_site" : "created",
              stage: null,
              channel,
              target: channel === "telegram" ? (ch.telegram.chat ?? "") : (ch.email.from ?? ""),
              template: null,
            });
          }}
        >
          {__("+ Добавить правило")}
        </button>
      )}
      {edit && (
        <RuleForm
          rule={edit}
          info={info}
          onCancel={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            say(true, __("Правило сохранено"));
            load();
          }}
        />
      )}

      <h2>{__("Журнал")}</h2>
      {!info.log.length ? (
        <p className="muted">{__("Пока ничего не отправлялось.")}</p>
      ) : (
        <table className="users notify-log">
          <tbody>
            {info.log.map((n) => (
              <tr key={n.id}>
                <td className="muted">{new Date(n.created_at).toLocaleString(adminLang())}</td>
                <td>
                  {n.subject}
                  <div className="muted">
                    {ruleTitle(n.rule ?? "")} → {n.channel === "telegram" ? "Telegram" : n.channel === "action" ? __("действие") : n.target}
                  </div>
                  {n.error && <div className="err-text">{n.error}</div>}
                </td>
                <td>
                  <span className={`stage stage-${n.status === "sent" ? "green" : n.status === "failed" ? "red" : n.status === "skipped" ? "gray" : "yellow"}`}>
                    {__(STATUS_RU[n.status] ?? n.status)}
                    {n.status === "pending" && n.attempts > 0 ? __(" (попытка {0})", { 0: n.attempts + 1 }) : ""}
                    {n.status === "pending" && new Date(n.next_at).getTime() > Date.now() + 60_000 ? ` · ${new Date(n.next_at).toLocaleString(adminLang(), { dateStyle: "short", timeStyle: "short" })}` : ""}
                  </span>
                  {(n.status === "failed" || n.status === "skipped") && (
                    <button
                      className="btn sm"
                      onClick={async () => {
                        await post({ op: "retry", id: n.id });
                        setTimeout(load, 1500);
                      }}
                    >
                      {__("Повторить")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p>
        <button className="btn sm" onClick={load}>
          {__("Обновить")}
        </button>
      </p>
    </main>
  );
}

function TelegramCard({ info, onDone, say }: { info: Info["channels"]["telegram"]; onDone: () => void; say: (ok: boolean, t: string) => void }) {
  const [token, setToken] = useState("");
  const [chat, setChat] = useState(info.chat ?? "");
  const [chats, setChats] = useState<{ id: string; name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  // Выбранный чат сохраняется сразу: отдельное «Сохранить» после «Найти чат» легко пропустить.
  const pickChat = async (c: { id: string; name: string }) => {
    setChat(c.id);
    const r = await post<{ ok: boolean; error?: string }>({ op: "telegram_save", token: null, chat: c.id });
    if (r.ok) {
      setChats(null);
      say(true, __("Чат «{0}» сохранён - уведомления будут приходить туда", { 0: c.name }));
      onDone();
    } else say(false, r.error ?? __("Ошибка"));
  };
  return (
    <div className="notify-card">
      <h3>
        Telegram {info.connected && <span className="stage stage-green">{__("подключён")}{info.bot ? ` · @${info.bot}` : ""}</span>}
      </h3>
      {!info.connected && (
        <ol className="muted small">
          <li>
            {__("В Telegram откройте")}{" "}<b>@BotFather</b>{__(", отправьте")}{" "}<code>/newbot</code>{__(", придумайте имя - он пришлёт токен.")}
          </li>
          <li>{__("Вставьте токен сюда и нажмите «Подключить».")}</li>
          <li>{__("Напишите своему боту любое сообщение (или добавьте его в рабочий чат) и нажмите «Найти чат».")}</li>
        </ol>
      )}
      <label className="field">
        <span>{__("Токен бота")}{info.connected ? __(" (оставьте пустым, чтобы не менять)") : ""}</span>
        <input type="password" autoComplete="off" value={token} placeholder="123456789:AAF…" onChange={(e) => setToken(e.target.value)} />
      </label>
      <label className="field">
        <span>{__("Чат для уведомлений")}</span>
        <input value={chat} placeholder={__("id чата")} onChange={(e) => setChat(e.target.value)} />
      </label>
      {chats && (
        <div className="blocks-pick">
          {!chats.length && <span className="muted">{__("Боту пока никто не писал. Напишите ему «привет» и нажмите «Найти чат» ещё раз.")}</span>}
          {chats.map((c) => (
            <button key={c.id} className="btn sm" disabled={busy} onClick={() => run(() => pickChat(c))}>
              {__(c.name)}
            </button>
          ))}
        </div>
      )}
      <div className="btns">
        <button
          className="btn primary"
          disabled={busy || (!token && !info.connected)}
          onClick={() =>
            run(async () => {
              const r = await post<{ ok: boolean; error?: string; bot?: string }>({ op: "telegram_save", token: token || null, chat });
              if (r.ok) {
                setToken("");
                say(true, r.bot ? __("Бот @{0} подключён", { 0: r.bot }) : __("Сохранено"));
                onDone();
              } else say(false, r.error ?? __("Ошибка"));
            })
          }
        >
          {info.connected ? __("Сохранить") : __("Подключить")}
        </button>
        {info.connected && (
          <>
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const r = await post<{ ok: boolean; error?: string; chats?: { id: string; name: string }[] }>({ op: "telegram_chats" });
                  if (!r.ok) return say(false, r.error ?? __("Ошибка"));
                  const found = r.chats ?? [];
                  if (found.length === 1) await pickChat(found[0]);
                  else setChats(found);
                })
              }
            >
              {__("Найти чат")}
            </button>
            <button
              className="btn"
              disabled={busy || !chat}
              onClick={() =>
                run(async () => {
                  const r = await post({ op: "test", channel: "telegram", target: chat });
                  say(r.ok, r.ok ? __("Пробное сообщение отправлено - проверьте Telegram") : (r.error ?? __("Ошибка")));
                })
              }
            >
              {__("Проверить")}
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() =>
                confirm(__("Отключить Telegram? Правила с Telegram перестанут доставляться.")) &&
                run(async () => {
                  await post({ op: "telegram_remove" });
                  onDone();
                })
              }
            >
              {__("Отключить")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function EmailCard({ info, onDone, say }: { info: Info["channels"]["email"]; onDone: () => void; say: (ok: boolean, t: string) => void }) {
  const [f, setF] = useState({ host: info.host ?? "", port: String(info.port ?? 587), user: info.user ?? "", password: "", from: info.from ?? "" });
  const [to, setTo] = useState(info.from ?? "");
  const [busy, setBusy] = useState(false);
  const inp = (k: keyof typeof f, label: string, ph = "", type = "text") => (
    <label className="field">
      <span>{label}</span>
      <input type={type} autoComplete="off" value={f[k]} placeholder={ph && __(ph)} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  return (
    <div className="notify-card">
      <h3>{__("Почта")}{" "}{info.connected && <span className="stage stage-green">{__("подключена")}</span>}</h3>
      {!info.connected && <p className="muted small">{__("Нужны настройки отправки (SMTP) вашей почты. Для Gmail: smtp.gmail.com, порт 587, пароль приложения из настроек аккаунта Google.")}</p>}
      <div className="row2">
        {inp("host", __("Почтовый сервер"), "smtp.gmail.com")}
        {inp("port", __("Порт"), "587")}
      </div>
      <div className="row2">
        {inp("user", __("Логин"), "you@gmail.com")}
        {inp("password", info.connected ? __("Пароль (пусто - не менять)") : __("Пароль"), "", "password")}
      </div>
      {inp("from", __("Отправитель"), "you@gmail.com")}
      <div className="btns">
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await post({ op: "email_save", ...f });
            setBusy(false);
            say(r.ok, r.ok ? __("Почта сохранена - отправьте проверочное письмо") : (r.error ?? __("Ошибка")));
            if (r.ok) {
              setF({ ...f, password: "" });
              onDone();
            }
          }}
        >
          {__("Сохранить")}
        </button>
        {info.connected && (
          <>
            <input className="inline-input" value={to} placeholder={__("куда")} onChange={(e) => setTo(e.target.value)} />
            <button
              className="btn"
              disabled={busy || !to}
              onClick={async () => {
                setBusy(true);
                const r = await post({ op: "test", channel: "email", target: to });
                setBusy(false);
                say(r.ok, r.ok ? __("Проверочное письмо отправлено на {0}", { 0: to }) : (r.error ?? __("Ошибка")));
              }}
            >
              {__("Проверить")}
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={async () => {
                if (!confirm(__("Отключить почту?"))) return;
                await post({ op: "email_remove" });
                onDone();
              }}
            >
              {__("Отключить")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function RuleForm({ rule, info, onCancel, onSaved }: { rule: Rule; info: Info; onCancel: () => void; onSaved: () => void }) {
  const [r, setR] = useState<Rule>(rule);
  const [errors, setErrors] = useState<{ field: string; message: string }[]>([]);
  const block = info.blocks.find((b) => b.id === r.block_id);
  const set = (patch: Partial<Rule>) => setR((x) => ({ ...x, ...patch }));
  const dates = block?.fields.filter((f) => f.type === "date") ?? [];
  const events = info.events.filter((e) =>
    e.key === "created_site" ? block?.form : e.key === "status_changed" || e.key === "stage_age" ? block?.statuses.length : e.key === "date" ? dates.length : true
  );
  const err = (f: string) => errors.filter((e) => e.field === f).map((e) => e.message).join("; ");
  const action = r.action ?? "notify";
  const shown = ["event", "target", "stage", "days", "action", "template", "field", "value", "subject", "instructions", "fields", "url"];
  return (
    <div className="notify-card rule-form">
      <h3>{r.id ? __("Изменить правило") : __("Новое правило")}</h3>
      <div className="row2">
        <label className="field">
          <span>{__("Блок")}</span>
          <select
            value={r.block_id}
            onChange={(e) => {
              const b = info.blocks.find((x) => x.id === e.target.value);
              set({ block_id: e.target.value, event: b?.form ? "created_site" : "created", stage: null });
            }}
          >
            {info.blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {__(b.title)}
                {b.active ? "" : __(" (выключен)")}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{__("Когда")}</span>
          <select
            value={r.event}
            onChange={(e) => {
              const ev = e.target.value;
              set({ event: ev, stage: null, field: ev === "date" ? (dates[0]?.key ?? null) : null, days: ev === "date" ? -1 : ev === "stage_age" ? 3 : null });
            }}
          >
            {events.map((e) => (
              <option key={e.key} value={e.key}>
                {__(e.label)}
              </option>
            ))}
          </select>
          {err("event") && <em className="err-text">{err("event")}</em>}
        </label>
      </div>
      {r.event === "date" && (
        <div className="row2">
          <label className="field">
            <span>{__("Какая дата")}</span>
            <select value={r.field ?? ""} onChange={(e) => set({ field: e.target.value })}>
              {dates.map((f) => (
                <option key={f.key} value={f.key}>
                  {__(f.label)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{__("Когда напомнить")}</span>
            <select value={String(r.days ?? 0)} onChange={(e) => set({ days: Number(e.target.value) })}>
              {[-7, -3, -2, -1, 0, 1, 3, 7, 30].map((d) => (
                <option key={d} value={d}>
                  {d === 0 ? __("в этот день") : d < 0 ? __("за {0} дн. до", { 0: -d }) : __("через {0} дн. после", { 0: d })}
                </option>
              ))}
            </select>
            {err("days") && <em className="err-text">{err("days")}</em>}
          </label>
        </div>
      )}
      {r.event === "stage_age" && (
        <div className="row2">
          <label className="field">
            <span>{__("Статус")}</span>
            <select value={r.stage ?? ""} onChange={(e) => set({ stage: e.target.value || null })}>
              <option value="">{__("выберите…")}</option>
              {block?.statuses.map((s) => (
                <option key={s.key} value={s.key}>
                  {__(s.label)}
                </option>
              ))}
            </select>
            {err("stage") && <em className="err-text">{err("stage")}</em>}
          </label>
          <label className="field">
            <span>{__("Дольше скольких дней")}</span>
            <input type="number" min={1} max={365} value={r.days ?? 3} onChange={(e) => set({ days: Number(e.target.value) })} />
            {err("days") && <em className="err-text">{err("days")}</em>}
          </label>
        </div>
      )}
      {r.event === "status_changed" && (
        <label className="field">
          <span>{__("На какой статус")}</span>
          <select value={r.stage ?? ""} onChange={(e) => set({ stage: e.target.value || null })}>
            <option value="">{__("на любой")}</option>
            {block?.statuses.map((s) => (
              <option key={s.key} value={s.key}>
                {__(s.label)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span>{__("Что сделать")}</span>
        <select value={action} onChange={(e) => set({ action: e.target.value, params: { ...(e.target.value === "ai" ? { only_empty: true, fields: [] } : {}), ...(r.params?.delay ? { delay: r.params.delay } : {}) }, template: null })}>
          {info.actions.map((a) => (
            <option key={a.key} value={a.key}>
              {__(a.label)}
            </option>
          ))}
        </select>
        {err("action") && <em className="err-text">{err("action")}</em>}
      </label>
      {action !== "notify" && <ActionParams r={r} block={block} set={set} err={err} />}
      {r.event !== "date" && r.event !== "stage_age" && (
        <label className="field">
          <span>{__("Выполнить")}</span>
          <select value={String(r.params?.delay ?? 0)} onChange={(e) => set({ params: { ...(r.params ?? {}), delay: Number(e.target.value) || undefined } })}>
            {DELAYS.map((d) => (
              <option key={d} value={d}>
                {d ? delayText(d) : __("сразу")}
              </option>
            ))}
          </select>
        </label>
      )}
      {action === "notify" && (
      <div className="row2">
        <label className="field">
          <span>{__("Куда")}</span>
          <select
            value={r.channel}
            onChange={(e) => {
              const c = e.target.value as Channel;
              set({ channel: c, target: c === "telegram" ? (info.channels.telegram.chat ?? "") : (info.channels.email.from ?? "") });
            }}
          >
            <option value="telegram">Telegram{info.channels.telegram.connected ? "" : __(" (не подключён)")}</option>
            <option value="email">{__("Почта")}{info.channels.email.connected ? "" : __(" (не подключена)")}</option>
          </select>
        </label>
        <label className="field">
          <span>{r.channel === "telegram" ? __("id чата") : __("Адреса через запятую")}</span>
          <input value={r.target} onChange={(e) => set({ target: e.target.value })} />
          {err("target") && <em className="err-text">{err("target")}</em>}
        </label>
      </div>
      )}
      {(action === "notify" || action === "email_client") && (
      <label className="field">
        <span>{action === "email_client" ? __("Текст письма") : __("Текст сообщения (пусто - все заполненные поля записи)")}</span>
        <textarea rows={3} value={r.template ?? ""} placeholder={__("Новая заявка: {title}, телефон {phone}")} onChange={(e) => set({ template: e.target.value || null })} />
        <small className="muted">
          {__("Подставляются:")}{" "}{"{title}"}{" "}{__("- название,")}{" "}{"{status}"}{" "}{__("- статус")}
          {block?.fields.length ? ", " + block.fields.map((f) => `{${f.key}} - ${__(f.label)}`).join(", ") : ""}
        </small>
        {err("template") && <em className="err-text">{err("template")}</em>}
      </label>
      )}
      <label className="field">
        <span>{__("Название правила (необязательно)")}</span>
        <input value={r.title} onChange={(e) => set({ title: e.target.value })} />
      </label>
      {errors.some((e) => !shown.includes(e.field)) && <div className="err">{errors.filter((e) => !shown.includes(e.field)).map((e) => e.message).join("; ")}</div>}
      <div className="btns">
        <button
          className="btn primary"
          onClick={async () => {
            const res = await post<{ ok: boolean; errors?: { field: string; message: string }[] }>({ op: "rule_save", rule: r });
            if (res.ok) onSaved();
            else setErrors(res.errors ?? []);
          }}
        >
          {__("Сохранить")}
        </button>
        <button className="btn" onClick={onCancel}>
          {__("Отмена")}
        </button>
      </div>
    </div>
  );
}

type Block = Info["blocks"][number];

/** Настройки действия правила: письмо клиенту, статус, поле, шаг ИИ, вебхук. */
function ActionParams({ r, block, set, err }: { r: Rule; block: Block | undefined; set: (p: Partial<Rule>) => void; err: (f: string) => string }) {
  const p = r.params ?? {};
  const put = (patch: NonNullable<Rule["params"]>) => set({ params: { ...p, ...patch } });
  const fields = block?.fields ?? [];
  const E = ({ f }: { f: string }) => (err(f) ? <em className="err-text">{err(f)}</em> : null);
  if (r.action === "email_client")
    return (
      <div className="row2">
        <label className="field">
          <span>{__("Кому (поле с e-mail)")}</span>
          <select value={p.field ?? ""} onChange={(e) => put({ field: e.target.value })}>
            <option value="">{__("выберите…")}</option>
            {fields.filter((f) => f.type === "email").map((f) => (
              <option key={f.key} value={f.key}>{__(f.label)}</option>
            ))}
          </select>
          <E f="field" />
        </label>
        <label className="field">
          <span>{__("Тема")}</span>
          <input value={p.subject ?? ""} placeholder={__("Заявка {title} принята")} onChange={(e) => put({ subject: e.target.value })} />
          <E f="subject" />
        </label>
      </div>
    );
  if (r.action === "set_stage")
    return (
      <label className="field">
        <span>{__("Новый статус")}</span>
        <select value={p.stage ?? ""} onChange={(e) => put({ stage: e.target.value })}>
          <option value="">{__("выберите…")}</option>
          {block?.statuses.map((s) => (
            <option key={s.key} value={s.key}>{__(s.label)}</option>
          ))}
        </select>
        <E f="stage" />
      </label>
    );
  if (r.action === "set_field") {
    const f = fields.find((x) => x.key === p.field);
    return (
      <div className="row2">
        <label className="field">
          <span>{__("Поле")}</span>
          <select value={p.field ?? ""} onChange={(e) => put({ field: e.target.value, value: null })}>
            <option value="">{__("выберите…")}</option>
            {fields.filter((x) => !["image", "file", "ref"].includes(x.type)).map((x) => (
              <option key={x.key} value={x.key}>{__(x.label)}</option>
            ))}
          </select>
          <E f="field" />
        </label>
        <label className="field">
          <span>{__("Значение")}</span>
          {f?.type === "select" ? (
            <select value={String(p.value ?? "")} onChange={(e) => put({ value: e.target.value })}>
              <option value="">—</option>
              {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : f?.type === "checkbox" ? (
            <select value={String(p.value ?? "")} onChange={(e) => put({ value: e.target.value === "true" })}>
              <option value="true">{__("да")}</option>
              <option value="false">{__("нет")}</option>
            </select>
          ) : (
            <input value={String(p.value ?? "")} type={f?.type === "date" ? "date" : f?.type === "number" ? "number" : "text"} onChange={(e) => put({ value: e.target.value })} />
          )}
          <E f="value" />
        </label>
      </div>
    );
  }
  if (r.action === "ai")
    return (
      <>
        <label className="field">
          <span>{__("Что сделать ИИ")}</span>
          <textarea rows={2} value={p.instructions ?? ""} placeholder={__("Прочитай заявку и файл, определи тип работ и срочность")} onChange={(e) => put({ instructions: e.target.value })} />
          <E f="instructions" />
        </label>
        <div className="field">
          <span>{__("Какие поля заполнить")}</span>
          <div className="check-list">
            {fields.filter((x) => !["image", "file", "ref"].includes(x.type)).map((x) => (
              <label key={x.key} className="check">
                <input
                  type="checkbox"
                  checked={!!p.fields?.includes(x.key)}
                  onChange={(e) => put({ fields: e.target.checked ? [...(p.fields ?? []), x.key] : (p.fields ?? []).filter((k) => k !== x.key) })}
                />{" "}
                {__(x.label)}
              </label>
            ))}
          </div>
          <E f="fields" />
        </div>
        <label className="check">
          <input type="checkbox" checked={p.only_empty !== false} onChange={(e) => put({ only_empty: e.target.checked })} /> {__("Только пустые поля")}
        </label>
      </>
    );
  if (r.action === "webhook")
    return (
      <label className="field">
        <span>{__("Адрес сервиса")}</span>
        <input value={p.url ?? ""} placeholder="https://" onChange={(e) => put({ url: e.target.value })} />
        <E f="url" />
      </label>
    );
  return null;
}
