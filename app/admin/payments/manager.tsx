"use client";
import { __ } from "@/core/i18n/admin";
import { formatMinor } from "@/core/site/money";
import { useCallback, useEffect, useState } from "react";

interface BlockPay {
  amount_field?: string | null;
  paid_field?: string | null;
  paid_stage?: string | null;
  form_amount?: number | null;
}
interface Opt {
  key: string;
  label: string;
}
interface Payment {
  id: string;
  token: string;
  title: string;
  amount: number;
  currency: string;
  status: "pending" | "claimed" | "paid" | "cancelled";
  method: string | null;
  block_id: string | null;
  payer: string | null;
  created_at: string;
  paid_at: string | null;
}
interface Info {
  methods: {
    active: boolean;
    currency: string;
    paypal: { email: string; sandbox?: boolean } | null;
    transfer: { name: string; iban?: string | null; bank?: string | null; blik_phone?: string | null; note?: string | null } | null;
    stripe: { mode: "test" | "live"; account: string | null; webhook: boolean; key_end: string } | null;
    blocks: Record<string, BlockPay>;
  };
  blocks: { id: string; title: string; form: boolean; statuses: Opt[]; numbers: Opt[]; checks: Opt[] }[];
  items: Payment[];
}
interface Plan {
  say: string;
  methods: { paypal: boolean; transfer: boolean; stripe: boolean };
  paypal_email: string | null;
  transfer: { name: string; iban: string | null; bank: string | null; blik_phone: string | null } | null;
  blocks: ({ block: string } & BlockPay)[];
  notify: { block: string; event: "paid" | "pay_claimed" }[];
  steps: string[];
}

type Say = (ok: boolean, text: string) => void;

async function post<T = { ok: boolean; error?: string; errors?: { field: string; message: string }[] }>(body: unknown): Promise<T> {
  const res = await fetch("/api/payments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return res.json().catch(() => ({ ok: false, error: __("Ошибка {0}", { 0: res.status }) }));
}
const errText = (r: { error?: string; errors?: { message: string }[] }) => r.error ?? r.errors?.map((e) => e.message).join("; ") ?? __("Ошибка");

export const STATUS_RU: Record<string, [string, string]> = {
  pending: ["ждёт оплаты", "gray"],
  claimed: ["клиент сообщил о переводе", "yellow"],
  paid: ["оплачено", "green"],
  cancelled: ["отменён", "red"],
};
export const METHOD_RU: Record<string, string> = { paypal: "PayPal", stripe: "Stripe", transfer: "перевод", manual: "вручную" };
export const money = (minor: number, cur: string) => formatMinor(minor, cur);
export const payCode = (token: string) => token.slice(0, 8).toUpperCase().replace(/[-_]/g, "X");

/** Оплата: способы (PayPal, перевод/BLIK, Stripe), оплата в блоках, ИИ-помощник, список платежей. */
export default function PaymentsManager() {
  const [info, setInfo] = useState<Info | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => fetch("/api/payments").then((r) => r.json()).then(setInfo), []);
  useEffect(() => {
    load();
  }, [load]);
  const say: Say = (ok, text) => {
    setNote({ ok, text });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  if (!info) return <main className="install">{__("Загрузка…")}</main>;
  const m = info.methods;
  const any = !!(m.paypal || m.transfer || m.stripe);

  return (
    <main className="install notify-page">
      <h1>{__("Оплата")}</h1>
      <p className="muted">
        {__("Клиент получает ссылку на страницу оплаты (или попадает на неё после формы на сайте) и платит удобным способом. Деньги идут сразу вам: сайт не видит и не хранит данные карт. Валюта:")}{" "}<b>{m.currency}</b>.
      </p>
      {note && <div className={note.ok ? "ok" : "err"}>{note.text}</div>}
      {!m.active && (
        <div className="err">
          {__("Блок «Оплата» выключен - клиенты не смогут платить.")}{" "}
          <button
            className="btn sm primary"
            onClick={async () => {
              const r = await fetch("/api/blocks/payments/status", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "active" }) });
              const j = await r.json().catch(() => ({}));
              say(r.ok, r.ok ? __("Блок «Оплата» включён") : (j.error ?? __("Не удалось включить блок")));
              load();
            }}
          >
            {__("Включить")}
          </button>
        </div>
      )}

      <AiHelper onDone={load} say={say} />

      <h2>{__("Способы оплаты")}</h2>
      <div className="notify-channels pay-cards">
        <PaypalCard info={m.paypal} onDone={load} say={say} />
        <TransferCard info={m.transfer} onDone={load} say={say} />
        <StripeCard info={m.stripe} onDone={load} say={say} />
      </div>

      <h2>{__("Оплата в блоках")}</h2>
      <p className="muted">
        {__("Для каждого блока: откуда брать сумму для ссылки на оплату и что отметить у записи, когда деньги пришли. Ссылку на оплату создаёт кнопка «Ссылка на оплату» в окне записи.")}
      </p>
      {!info.blocks.length && <p className="muted">{__("Пока нет блоков с записями.")}</p>}
      {info.blocks.length > 0 && (
        <table className="users">
          <tbody>
            {info.blocks.map((b) => (
              <BlockRow key={b.id} b={b} cfg={m.blocks[b.id] ?? {}} currency={m.currency} onDone={load} say={say} />
            ))}
          </tbody>
        </table>
      )}

      <h2>{__("Платежи")}</h2>
      {any ? <NewLink onDone={load} say={say} /> : <p className="muted">{__("Включите хотя бы один способ оплаты выше - тогда можно будет создавать ссылки.")}</p>}
      <PaymentsTable items={info.items} blocks={info.blocks} onDone={load} say={say} />
    </main>
  );
}

function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  return [busy, run] as const;
}

function PaypalCard({ info, onDone, say }: { info: Info["methods"]["paypal"]; onDone: () => void; say: Say }) {
  const [email, setEmail] = useState(info?.email ?? "");
  const [sandbox, setSandbox] = useState(!!info?.sandbox);
  const [busy, run] = useBusy();
  return (
    <div className="notify-card">
      <h3>PayPal {info && <span className="stage stage-green">{__("включён")}{info.sandbox ? __(" · тест") : ""}</span>}</h3>
      <p className="muted small">{__("Нужен только e-mail вашего аккаунта PayPal (лучше бизнес-аккаунт). Клиент платит на сайте PayPal, деньги приходят вам.")}</p>
      <label className="field">
        <span>{__("E-mail аккаунта PayPal")}</span>
        <input type="email" value={email} placeholder="shop@example.com" onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="check small">
        <input type="checkbox" checked={sandbox} onChange={(e) => setSandbox(e.target.checked)} />{" "}{__("Тестовый режим (PayPal Sandbox)")}
      </label>
      <div className="btns">
        <button
          className="btn primary"
          disabled={busy || !email}
          onClick={() =>
            run(async () => {
              const r = await post({ op: "paypal_save", email, sandbox });
              say(r.ok, r.ok ? __("PayPal включён") : errText(r));
              if (r.ok) onDone();
            })
          }
        >
          {info ? __("Сохранить") : __("Включить")}
        </button>
        {info && (
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (!confirm(__("Выключить оплату через PayPal?"))) return;
                await post({ op: "paypal_remove" });
                setEmail("");
                onDone();
              })
            }
          >
            {__("Выключить")}
          </button>
        )}
      </div>
      <p className="muted small">
        {__("Подтверждение приходит от PayPal само, когда сайт открыт из интернета. Пока сайт только на этом компьютере - отмечайте оплату вручную.")}
      </p>
    </div>
  );
}

function TransferCard({ info, onDone, say }: { info: Info["methods"]["transfer"]; onDone: () => void; say: Say }) {
  const [v, setV] = useState({ name: info?.name ?? "", iban: info?.iban ?? "", bank: info?.bank ?? "", blik_phone: info?.blik_phone ?? "", note: info?.note ?? "" });
  const [errors, setErrors] = useState<{ field: string; message: string }[]>([]);
  const [busy, run] = useBusy();
  const f = (k: keyof typeof v, label: string, ph = "") => {
    const e = errors.filter((x) => x.field === k).map((x) => x.message).join("; ");
    return (
      <label className={`field ${e ? "has-err" : ""}`}>
        <span>{label}</span>
        <input value={v[k]} placeholder={ph && __(ph)} onChange={(x) => setV({ ...v, [k]: x.target.value })} />
        {e && <em>{e}</em>}
      </label>
    );
  };
  return (
    <div className="notify-card">
      <h3>{__("Перевод и BLIK")}{" "}{info && <span className="stage stage-green">{__("включён")}</span>}</h3>
      <p className="muted small">{__("Ничего подключать не нужно: клиент видит реквизиты и нажимает «Я оплатил(а)». Деньги вы проверяете в банке и подтверждаете здесь.")}</p>
      {f("name", __("Получатель"), "Jan Kowalski / Firma Sp. z o.o.")}
      {f("iban", __("Номер счёта (IBAN)"), "PL61 1090 1014 0000 0712 1981 2874")}
      {f("bank", __("Банк (необязательно)"), "PKO BP")}
      {f("blik_phone", __("Телефон для BLIK (необязательно)"), "+48 600 100 200")}
      {f("note", __("Примечание для клиента (необязательно)"))}
      <div className="btns">
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const r = await post({ op: "transfer_save", ...v });
              setErrors(r.errors ?? []);
              if (r.ok) {
                say(true, __("Реквизиты для перевода сохранены"));
                onDone();
              }
            })
          }
        >
          {info ? __("Сохранить") : __("Включить")}
        </button>
        {info && (
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (!confirm(__("Выключить оплату переводом?"))) return;
                await post({ op: "transfer_remove" });
                onDone();
              })
            }
          >
            {__("Выключить")}
          </button>
        )}
      </div>
    </div>
  );
}

function StripeCard({ info, onDone, say }: { info: Info["methods"]["stripe"]; onDone: () => void; say: Say }) {
  const [key, setKey] = useState("");
  const [hook, setHook] = useState("");
  const [busy, run] = useBusy();
  return (
    <div className="notify-card">
      <h3>
        Stripe {info && <span className={`stage ${info.mode === "test" ? "stage-yellow" : "stage-green"}`}>{info.mode === "test" ? __("тестовый режим") : __("подключён")}</span>}
      </h3>
      <p className="muted small">{__("Карты, BLIK, Przelewy24, Apple Pay и Google Pay. Сайт сам узнаёт, что деньги пришли.")}</p>
      {!info && (
        <ol className="muted small">
          <li>
            {__("Зарегистрируйтесь на")}{" "}<b>stripe.com</b>{" "}{__("и подтвердите данные фирмы или свои.")}
          </li>
          <li>
            {__("В разделе")}{" "}<b>Developers → API keys</b>{" "}{__("скопируйте")}{" "}<b>Secret key</b>{" "}{__("(начинается с")}{" "}<code>sk_live_</code>{__("; для пробы -")}{" "}<code>sk_test_</code>).
          </li>
          <li>
            {__("Вставьте сюда. BLIK и Przelewy24 включаются в Stripe:")}{" "}<b>Settings → Payment methods</b>.
          </li>
        </ol>
      )}
      {info && (
        <p className="small">
          {info.account ? __("Аккаунт: {0} · ", { 0: info.account }) : ""}{__("ключ …")}{info.key_end}
          {info.webhook ? __(" · вебхук настроен") : ""}
        </p>
      )}
      <label className="field">
        <span>{__("Секретный ключ")}{info ? __(" (пусто - не менять)") : ""}</span>
        <input type="password" autoComplete="off" value={key} placeholder="sk_live_…" onChange={(e) => setKey(e.target.value)} />
      </label>
      <details className="small">
        <summary className="muted">{__("Вебхук (необязательно)")}</summary>
        <p className="muted small">
          {__("Без вебхука оплата подтверждается, когда клиент возвращается на сайт. С вебхуком - даже если он закрыл страницу. В Stripe: Developers → Webhooks → адрес")}{" "}
          <code>{__("https://ваш-домен/api/payments/stripe")}</code>{__(", событие")}{" "}<code>checkout.session.completed</code>.
        </p>
        <label className="field">
          <span>Signing secret</span>
          <input type="password" autoComplete="off" value={hook} placeholder="whsec_…" onChange={(e) => setHook(e.target.value)} />
        </label>
      </details>
      <div className="btns">
        <button
          className="btn primary"
          disabled={busy || (!key && !hook && !info) || (!key && !hook)}
          onClick={() =>
            run(async () => {
              const r = await post({ op: "stripe_save", key, webhook_secret: hook });
              say(r.ok, r.ok ? __("Stripe подключён - ключ проверен") : errText(r));
              if (r.ok) {
                setKey("");
                setHook("");
                onDone();
              }
            })
          }
        >
          {busy ? __("Проверяю…") : info ? __("Сохранить") : __("Подключить")}
        </button>
        {info && (
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (!confirm(__("Отключить Stripe? Ключ будет удалён с сайта."))) return;
                await post({ op: "stripe_remove" });
                onDone();
              })
            }
          >
            {__("Отключить")}
          </button>
        )}
      </div>
    </div>
  );
}

function BlockRow({ b, cfg, currency, onDone, say }: { b: Info["blocks"][number]; cfg: BlockPay; currency: string; onDone: () => void; say: Say }) {
  const [v, setV] = useState({
    amount_field: cfg.amount_field ?? "",
    paid_field: cfg.paid_field ?? "",
    paid_stage: cfg.paid_stage ?? "",
    form_amount: cfg.form_amount ? String(cfg.form_amount / 100).replace(".", ",") : "",
  });
  const [busy, run] = useBusy();
  const sel = (k: "amount_field" | "paid_field" | "paid_stage", opts: Opt[], empty: string) => (
    <select value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })}>
      <option value="">{empty}</option>
      {opts.map((o) => (
        <option key={o.key} value={o.key}>
          {__(o.label)}
        </option>
      ))}
    </select>
  );
  const on = !!(cfg.amount_field || cfg.paid_field || cfg.paid_stage || cfg.form_amount);
  return (
    <tr>
      <td>
        <b>{__(b.title)}</b> {on && <span className="stage stage-green">{__("оплата")}</span>}
        <div className="pay-block-grid">
          <label className="field">
            <span>{__("Сумма из поля")}</span>
            {sel("amount_field", b.numbers, b.numbers.length ? __("— вписывать вручную —") : __("нет числовых полей"))}
          </label>
          <label className="field">
            <span>{__("После оплаты поставить галочку")}</span>
            {sel("paid_field", b.checks, b.checks.length ? __("— не ставить —") : __("нет полей-галочек"))}
          </label>
          <label className="field">
            <span>{__("После оплаты перевести в статус")}</span>
            {sel("paid_stage", b.statuses, b.statuses.length ? __("— не менять —") : __("нет статусов"))}
          </label>
          {b.form && (
            <label className="field">
              <span>{__("Предоплата после формы,")}{" "}{currency}</span>
              <input value={v.form_amount} placeholder={__("без оплаты")} inputMode="decimal" onChange={(e) => setV({ ...v, form_amount: e.target.value })} />
            </label>
          )}
        </div>
      </td>
      <td style={{ whiteSpace: "nowrap", verticalAlign: "bottom" }}>
        <button
          className="btn sm"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const r = await post({ op: "block_save", block: b.id, cfg: { ...v, form_amount: v.form_amount || null } });
              say(r.ok, r.ok ? __("«{0}»: сохранено", { 0: b.title }) : errText(r));
              if (r.ok) onDone();
            })
          }
        >
          {__("Сохранить")}
        </button>
      </td>
    </tr>
  );
}

function NewLink({ onDone, say }: { onDone: () => void; say: Say }) {
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [busy, run] = useBusy();
  return (
    <div className="notify-card">
      <h3>{__("Новая ссылка на оплату")}</h3>
      <div className="pay-new">
        <label className="field">
          <span>{__("За что")}</span>
          <input value={title} placeholder={__("Ремонт подвески, Audi A4")} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          <span>{__("Сумма")}</span>
          <input value={amount} placeholder="350" inputMode="decimal" onChange={(e) => setAmount(e.target.value)} />
        </label>
      </div>
      <div className="btns">
        <button
          className="btn primary"
          disabled={busy || !title || !amount}
          onClick={() =>
            run(async () => {
              const r = await post<{ ok: boolean; payment?: Payment; error?: string; errors?: { field: string; message: string }[] }>({ op: "create", title, amount });
              if (!r.ok || !r.payment) return say(false, errText(r));
              const url = `${window.location.origin}/pay/${r.payment.token}`;
              setLink(url);
              navigator.clipboard?.writeText(url).catch(() => {});
              setTitle("");
              setAmount("");
              onDone();
            })
          }
        >
          {__("Создать ссылку")}
        </button>
      </div>
      {link && (
        <p className="ok small">
          {__("Ссылка скопирована - отправьте её клиенту:")}{" "}<a href={link} target="_blank" rel="noreferrer">{link}</a>
        </p>
      )}
    </div>
  );
}

export function PaymentsTable({ items, blocks, onDone, say }: { items: Payment[]; blocks?: { id: string; title: string }[]; onDone: () => void; say: Say }) {
  const [busy, run] = useBusy();
  if (!items.length) return <p className="muted">{__("Платежей пока нет.")}</p>;
  const setStatus = (p: Payment, status: string, ask: string) =>
    run(async () => {
      if (!confirm(ask)) return;
      const r = await post({ op: "status", id: p.id, status });
      if (!r.ok) say(false, errText(r));
      onDone();
    });
  return (
    <table className="users pay-table">
      <tbody>
        {items.map((p) => {
          const [label0, color] = STATUS_RU[p.status] ?? [p.status, "gray"];
          const label = __(label0);
          const url = `/pay/${p.token}`;
          return (
            <tr key={p.id}>
              <td>
                <b>{money(p.amount, p.currency)}</b> · {__(p.title)}
                <div className="muted small">
                  № {payCode(p.token)} · {new Date(p.created_at).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}
                  {p.block_id && blocks ? ` · ${blocks.find((b) => b.id === p.block_id)?.title ?? p.block_id}` : ""}
                  {p.paid_at ? __(" · оплачено {0}", { 0: new Date(p.paid_at).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }) }) : ""}
                  {p.method ? ` · ${__(METHOD_RU[p.method] ?? p.method)}` : ""}
                  {p.payer ? ` · ${p.payer}` : ""}
                </div>
              </td>
              <td>
                <span className={`stage stage-${color}`}>{label}</span>
              </td>
              <td style={{ whiteSpace: "nowrap" }}>
                <button
                  className="btn sm"
                  onClick={() => navigator.clipboard?.writeText(window.location.origin + url).then(() => say(true, __("Ссылка скопирована")))}
                  title={url}
                >
                  {__("Ссылка")}
                </button>{" "}
                {(p.status === "pending" || p.status === "claimed") && (
                  <>
                    <button className="btn sm" disabled={busy} onClick={() => setStatus(p, "paid", __("Отметить «{0}» оплаченным? Проверьте, что деньги пришли.", { 0: p.title }))}>
                      {__("Оплачено")}
                    </button>{" "}
                    <button className="btn sm danger" disabled={busy} onClick={() => setStatus(p, "cancelled", __("Отменить платёж «{0}»? Ссылка перестанет работать.", { 0: p.title }))}>
                      {__("Отменить")}
                    </button>
                  </>
                )}
                {p.status === "cancelled" && (
                  <button className="btn sm" disabled={busy} onClick={() => setStatus(p, "pending", __("Снова открыть этот платёж?"))}>
                    {__("Вернуть")}
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function AiHelper({ onDone, say }: { onDone: () => void; say: Say }) {
  const [text, setText] = useState("");
  const [plan, setPlan] = useState<{ plan: Plan; dropped: string[] } | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [busy, run] = useBusy();
  const [result, setResult] = useState<{ done: string[]; errors: string[] } | null>(null);
  const bt = (id: string) => info?.blocks.find((b) => b.id === id);
  const label = (opts: Opt[] | undefined, k: string | null | undefined) => opts?.find((o) => o.key === k)?.label ?? k;
  return (
    <div className="notify-card pay-ai">
      <h3>{__("ИИ-помощник")}</h3>
      <p className="muted small">
        {__("Расскажите своими словами, как вы берёте деньги - ИИ предложит, что включить, где брать сумму, что отмечать после оплаты и о чём сообщать. Ничего не меняется, пока вы не нажмёте «Применить». Ключи и пароли ИИ не получает.")}
      </p>
      <label className="field">
        <textarea
          rows={3}
          value={text}
          placeholder={__("Например: автосервис в Польше. Клиенты платят после ремонта, чаще BLIK. Хочу, чтобы при записи на сайте брали предоплату 50 zł, а после оплаты ремонт отмечался оплаченным.")}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="btns">
        <button
          className="btn primary"
          disabled={busy || text.trim().length < 5}
          onClick={() =>
            run(async () => {
              setResult(null);
              const [r, i] = await Promise.all([post<{ ok: boolean; plan?: Plan; dropped?: string[]; error?: string }>({ op: "ai_plan", text }), fetch("/api/payments").then((x) => x.json())]);
              setInfo(i);
              if (!r.ok || !r.plan) return say(false, r.error ?? __("ИИ не ответил"));
              setPlan({ plan: r.plan, dropped: r.dropped ?? [] });
            })
          }
        >
          {busy && !plan ? __("Думаю…") : __("Предложить настройку")}
        </button>
      </div>
      {plan && (
        <div className="pay-plan">
          {plan.plan.say && <p>{plan.plan.say}</p>}
          <p className="small">
            <b>{__("Способы:")}</b>{" "}
            {[plan.plan.methods.stripe && __("Stripe (карты, BLIK)"), plan.plan.methods.paypal && "PayPal", plan.plan.methods.transfer && __("перевод / BLIK на телефон")].filter(Boolean).join(", ") ||
              "—"}
          </p>
          <ul className="small">
            {plan.plan.paypal_email && <li>PayPal: {plan.plan.paypal_email}</li>}
            {plan.plan.transfer && (
              <li>
                {__("Перевод:")}{" "}{__(plan.plan.transfer.name)}
                {plan.plan.transfer.iban ? __(", счёт {0}", { 0: plan.plan.transfer.iban }) : ""}
                {plan.plan.transfer.blik_phone ? `, BLIK ${plan.plan.transfer.blik_phone}` : ""}
              </li>
            )}
            {plan.plan.blocks.map((b) => {
              const blk = bt(b.block);
              return (
                <li key={b.block}>
                  «{blk?.title ?? b.block}»:{" "}
                  {[
                    b.amount_field && __("сумма из «{0}»", { 0: label(blk?.numbers, b.amount_field) }),
                    b.paid_field && __("после оплаты галочка «{0}»", { 0: label(blk?.checks, b.paid_field) }),
                    b.paid_stage && __("статус «{0}»", { 0: label(blk?.statuses, b.paid_stage) }),
                    b.form_amount && __("предоплата {0} {1} после формы", { 0: b.form_amount, 1: info?.methods.currency ?? "" }),
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </li>
              );
            })}
            {plan.plan.notify.map((n) => (
              <li key={n.block + n.event}>
                {__("Уведомление: «")}{bt(n.block)?.title ?? n.block}» - {n.event === "paid" ? __("оплата получена") : __("клиент сообщил о переводе")}
              </li>
            ))}
          </ul>
          {plan.plan.steps.length > 0 && (
            <>
              <b className="small">{__("Что сделать вам:")}</b>
              <ol className="small">
                {plan.plan.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </>
          )}
          {plan.dropped.length > 0 && <p className="muted small">{__("Не взято из ответа ИИ:")}{" "}{plan.dropped.join("; ")}.</p>}
          <div className="btns">
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const r = await post<{ ok: boolean; done: string[]; errors: string[] }>({ op: "ai_apply", plan: plan.plan, text });
                  setResult(r);
                  if (r.done?.length) onDone();
                  if (!r.errors?.length) setPlan(null);
                })
              }
            >
              {__("Применить")}
            </button>
            <button className="btn" onClick={() => setPlan(null)}>
              {__("Отмена")}
            </button>
          </div>
        </div>
      )}
      {result && (
        <div className={result.errors.length ? "err" : "ok"}>
          {result.done.length > 0 && <div>{__("Готово:")}{" "}{result.done.join("; ")}.</div>}
          {result.errors.map((e) => (
            <div key={e}>{e}</div>
          ))}
          {!result.done.length && !result.errors.length && <div>{__("Нечего применять.")}</div>}
        </div>
      )}
    </div>
  );
}
