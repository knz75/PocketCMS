import { currencyDigits, formatMinor, providerAmount, roundMinor } from "@/core/site/money";
import "server-only";
import crypto from "node:crypto";
import { sql } from "../db/pg";
import { publish } from "../bus";
import { getSettings, setSetting, type BlockPay, type PaymentSettings } from "../db/settings";
import { deleteSecret, getSecret, setSecret } from "../secrets";
import type { BlockSpec } from "../declarative/spec";
import type { FieldError } from "../registry/types";

// Приём оплаты. Три способа, их можно включать вместе:
//  - PayPal: нужен только e-mail аккаунта. Подтверждение - уведомление PayPal (IPN), которое
//    сайт перепроверяет у самого PayPal; без него владелец отмечает оплату вручную.
//  - Перевод / BLIK по номеру телефона: реквизиты на странице оплаты, клиент нажимает
//    «Я оплатил(а)», владелец сверяет с банком и подтверждает.
//  - Stripe (карты, BLIK, Przelewy24): секретный ключ; сайт создаёт страницу оплаты Stripe
//    и сам проверяет у Stripe, что деньги пришли.
// Деньги идут напрямую владельцу: сайт не хранит и не видит данные карт.

export type PayStatus = "pending" | "claimed" | "paid" | "cancelled";
export type PayMethod = "paypal" | "transfer" | "stripe" | "manual";

export interface Payment {
  id: string;
  token: string;
  title: string;
  /** В минимальных единицах (гроши) */
  amount: number;
  currency: string;
  status: PayStatus;
  method: PayMethod | null;
  block_id: string | null;
  record_id: string | null;
  payer: string | null;
  provider_ref: string | null;
  stripe_session: string | null;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
}

/** Сеть. В тестах подменяется, чтобы не ходить в PayPal и Stripe. */
export const net = { fetch: (url: string, init?: RequestInit) => fetch(url, init) };

export const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const TOKEN = /^[A-Za-z0-9_-]{16,40}$/;
export const MAX_AMOUNT = 100_000_000; // 1 млн в основной валюте

export async function paySettings(): Promise<PaymentSettings> {
  return (await getSettings()).payments ?? {};
}
async function savePaySettings(patch: Partial<PaymentSettings>) {
  const cur = await paySettings();
  const next = { ...cur, ...patch };
  for (const k of Object.keys(next) as (keyof PaymentSettings)[]) if (next[k] === undefined) delete next[k];
  await setSetting("payments", next);
}

export async function currency(): Promise<string> {
  return ((await getSettings()).currency ?? "PLN").toUpperCase();
}

// ---------- деньги ----------

/** "1 200,50" -> 120050 (гроши). null - не число или вне пределов. */
export function toMinor(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(/[\s ]/g, "").replace(",", "."));
  if (!Number.isFinite(n)) return null;
  const m = Math.round(n * 100);
  return m > 0 && m <= MAX_AMOUNT ? m : null;
}

/** Сумма для людей: «1 200,50 zł», «$1,200.50», «¥1,201» - знак и формат по валюте и языку сайта. */
export function fmtMoney(minor: number, cur: string, lang = "ru"): string {
  return formatMinor(minor, cur, lang);
}

/** Короткий номер платежа: его клиент пишет в назначении перевода. */
export const payCode = (token: string) => token.slice(0, 8).toUpperCase().replace(/[-_]/g, "X");

// ---------- настройки способов оплаты ----------

/** Что настроено (без ключей - они не уходят в браузер). */
export async function methodsInfo() {
  const s = await paySettings();
  const key = await getSecret(null, "stripe_key");
  return {
    active: await paymentsOn(),
    currency: await currency(),
    paypal: s.paypal ?? null,
    transfer: s.transfer ?? null,
    stripe: key && s.stripe ? { mode: s.stripe.mode, account: s.stripe.account ?? null, webhook: !!(await getSecret(null, "stripe_webhook")), key_end: key.slice(-4) } : null,
    blocks: s.blocks ?? {},
  };
}

/** Блок «Оплата» включён на схеме. Выключен - новые оплаты не принимаются (уже начатые подтверждаются). */
export async function paymentsOn(): Promise<boolean> {
  const [b] = await sql()`select status from blocks where id = 'payments'`;
  return b?.status === "active";
}

/** Блок включён и есть хоть один способ оплаты. */
export async function anyMethod(): Promise<boolean> {
  if (!(await paymentsOn())) return false;
  const s = await paySettings();
  return !!(s.paypal || s.transfer || (s.stripe && (await getSecret(null, "stripe_key"))));
}

export async function savePaypal(b: { email?: unknown; sandbox?: unknown }): Promise<{ ok: boolean; error?: string }> {
  const email = String(b.email ?? "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 200) return { ok: false, error: "Укажите e-mail, на который зарегистрирован PayPal" };
  await savePaySettings({ paypal: { email, sandbox: b.sandbox === true } });
  return { ok: true };
}

export async function removePaypal() {
  await savePaySettings({ paypal: undefined });
}

/** IBAN: проверка контрольной суммы. 26 цифр без букв - польский счёт. */
export function cleanIban(raw: string): string | null {
  let s = raw.replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{26}$/.test(s)) s = "PL" + s;
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return null;
  const moved = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of moved) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1 ? s : null;
}
/** Польский счёт - как в банке: "61 1090 1014 …"; другой IBAN - группами по 4. */
export const fmtIban = (s: string) =>
  s.startsWith("PL") ? (s.slice(2, 4) + " " + s.slice(4).replace(/(.{4})/g, "$1 ")).trim() : s.replace(/(.{4})/g, "$1 ").trim();

const PHONE = /^\+?[\d\s()-]{9,20}$/;

export async function saveTransfer(b: Record<string, unknown>): Promise<{ ok: boolean; errors?: FieldError[] }> {
  const str = (k: string, max: number) => String(b[k] ?? "").trim().replace(/\s+/g, " ").slice(0, max);
  const errors: FieldError[] = [];
  const name = str("name", 140);
  if (!name) errors.push({ field: "name", message: "Укажите получателя (имя или название фирмы)" });
  const ibanRaw = str("iban", 60);
  const iban = ibanRaw ? cleanIban(ibanRaw) : null;
  if (ibanRaw && !iban) errors.push({ field: "iban", message: "Номер счёта с ошибкой - проверьте цифры" });
  const blik = str("blik_phone", 24);
  if (blik && !PHONE.test(blik)) errors.push({ field: "blik_phone", message: "Неверный номер телефона" });
  if (!ibanRaw && !blik) errors.push({ field: "iban", message: "Укажите номер счёта или телефон для BLIK" });
  if (errors.length) return { ok: false, errors };
  await savePaySettings({ transfer: { name, iban, bank: str("bank", 80) || null, blik_phone: blik || null, note: str("note", 300) || null } });
  return { ok: true };
}

export async function removeTransfer() {
  await savePaySettings({ transfer: undefined });
}

const STRIPE = "https://api.stripe.com/v1";

async function stripeCall(key: string, path: string, form?: Record<string, string>): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await net.fetch(`${STRIPE}${path}`, {
      method: form ? "POST" : "GET",
      headers: { authorization: `Bearer ${key}`, ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
      body: form ? new URLSearchParams(form).toString() : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new PayError("Сайт не смог связаться со Stripe - проверьте доступ сервера в интернет");
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = String((data.error as { message?: string })?.message ?? `HTTP ${res.status}`);
    if (res.status === 401) throw new PayError("Stripe не принял ключ - скопируйте секретный ключ ещё раз");
    throw new PayError(`Stripe: ${msg.slice(0, 200)}`);
  }
  return data;
}

export class PayError extends Error {}

export async function saveStripe(b: { key?: unknown; webhook_secret?: unknown }): Promise<{ ok: boolean; error?: string }> {
  const key = String(b.key ?? "").trim();
  const hook = String(b.webhook_secret ?? "").trim();
  const cur = await getSecret(null, "stripe_key");
  const useKey = key || cur;
  if (!useKey) return { ok: false, error: "Вставьте секретный ключ Stripe" };
  if (key) {
    if (/^pk_/.test(key)) return { ok: false, error: "Это публикуемый ключ (pk_…). Нужен секретный: sk_live_… или sk_test_…" };
    if (!/^(sk|rk)_(live|test)_[A-Za-z0-9]{10,}$/.test(key)) return { ok: false, error: "Ключ Stripe начинается с sk_live_ или sk_test_" };
  }
  if (hook && !/^whsec_[A-Za-z0-9+/=]{10,}$/.test(hook)) return { ok: false, error: "Секрет вебхука начинается с whsec_" };
  let account: string | null = null;
  try {
    await stripeCall(useKey, "/checkout/sessions?limit=1");
    const acc = await stripeCall(useKey, "/account").catch(() => null);
    const prof = acc?.business_profile as { name?: string } | undefined;
    account = (prof?.name || (acc?.settings as { dashboard?: { display_name?: string } })?.dashboard?.display_name || (acc?.email as string) || null) ?? null;
  } catch (e) {
    return { ok: false, error: e instanceof PayError ? e.message : "Не удалось проверить ключ" };
  }
  if (key) await setSecret(null, "stripe_key", key);
  if (hook) await setSecret(null, "stripe_webhook", hook);
  await savePaySettings({ stripe: { mode: /_test_/.test(useKey) ? "test" : "live", account, webhook: !!(hook || (await getSecret(null, "stripe_webhook"))) } });
  return { ok: true };
}

export async function removeStripe() {
  await deleteSecret(null, "stripe_key");
  await deleteSecret(null, "stripe_webhook");
  await savePaySettings({ stripe: undefined });
}

// ---------- оплата в блоках ----------

export function cleanBlockPay(spec: BlockSpec, raw: unknown): { ok: true; cfg: BlockPay } | { ok: false; errors: FieldError[] } {
  const b = (raw ?? {}) as Record<string, unknown>;
  const errors: FieldError[] = [];
  const pick = (k: string) => (typeof b[k] === "string" && b[k] ? (b[k] as string) : null);
  const amount_field = pick("amount_field");
  if (amount_field && !spec.fields.some((f) => f.key === amount_field && f.type === "number")) errors.push({ field: "amount_field", message: "Сумма берётся только из числового поля" });
  const paid_field = pick("paid_field");
  if (paid_field && !spec.fields.some((f) => f.key === paid_field && f.type === "checkbox")) errors.push({ field: "paid_field", message: "Отметка об оплате - только поле-галочка" });
  const paid_stage = pick("paid_stage");
  if (paid_stage && !spec.statuses?.some((s) => s.key === paid_stage)) errors.push({ field: "paid_stage", message: "Такого статуса нет" });
  let form_amount: number | null = null;
  if (b.form_amount !== null && b.form_amount !== undefined && String(b.form_amount).trim() !== "") {
    form_amount = toMinor(b.form_amount);
    if (!spec.form) errors.push({ field: "form_amount", message: `У блока «${spec.title}» нет формы на сайте` });
    else if (form_amount === null) errors.push({ field: "form_amount", message: "Укажите сумму числом" });
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, cfg: { amount_field, paid_field, paid_stage, form_amount } };
}

export async function saveBlockPay(spec: BlockSpec, raw: unknown): Promise<{ ok: boolean; errors?: FieldError[] }> {
  const c = cleanBlockPay(spec, raw);
  if (!c.ok) return c;
  const blocks = { ...((await paySettings()).blocks ?? {}) };
  const empty = !c.cfg.amount_field && !c.cfg.paid_field && !c.cfg.paid_stage && !c.cfg.form_amount;
  if (empty) delete blocks[spec.id];
  else blocks[spec.id] = c.cfg;
  await savePaySettings({ blocks });
  return { ok: true };
}

// ---------- платежи ----------

const row = (r: Record<string, unknown>): Payment => ({
  ...(r as unknown as Payment),
  created_at: new Date(r.created_at as string).toISOString(),
  updated_at: new Date(r.updated_at as string).toISOString(),
  paid_at: r.paid_at ? new Date(r.paid_at as string).toISOString() : null,
});

export async function getPayment(token: string): Promise<Payment | null> {
  if (!TOKEN.test(token)) return null;
  const [r] = await sql()`select * from payments where token = ${token}`;
  return r ? row(r) : null;
}

export async function getPaymentById(id: string): Promise<Payment | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await sql()`select * from payments where id = ${id}`;
  return r ? row(r) : null;
}

export async function listPayments(opts: { record_id?: string; limit?: number } = {}): Promise<Payment[]> {
  const lim = Math.min(opts.limit ?? 100, 500);
  const rows = opts.record_id
    ? await sql()`select * from payments where record_id = ${opts.record_id} order by created_at desc limit ${lim}`
    : await sql()`select * from payments order by created_at desc limit ${lim}`;
  return rows.map(row);
}

export async function createPayment(b: { title?: unknown; amount?: unknown; block_id?: string | null; record_id?: string | null }): Promise<{ ok: true; payment: Payment } | { ok: false; errors: FieldError[] }> {
  const errors: FieldError[] = [];
  const title = String(b.title ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
  if (!title) errors.push({ field: "title", message: "Напишите, за что оплата" });
  const amount = typeof b.amount === "number" && Number.isInteger(b.amount) ? (b.amount > 0 && b.amount <= MAX_AMOUNT ? b.amount : null) : toMinor(b.amount);
  if (amount === null) errors.push({ field: "amount", message: "Укажите сумму больше нуля" });
  if (errors.length) return { ok: false, errors };
  const cur = await currency();
  const token = crypto.randomBytes(18).toString("base64url");
  // У валют без копеек (JPY, KRW) сумма округляется до целых.
  const [r] = await sql()`
    insert into payments (token, title, amount, currency, block_id, record_id)
    values (${token}, ${title}, ${roundMinor(amount!, cur)}, ${cur}, ${b.block_id ?? null}, ${b.record_id ?? null}) returning *`;
  return { ok: true, payment: row(r) };
}

/** Сумма и название для ссылки по записи блока (из настроек оплаты блока). */
export async function recordDefaults(spec: BlockSpec, rec: { data: Record<string, unknown> }) {
  const cfg = (await paySettings()).blocks?.[spec.id];
  const v = cfg?.amount_field ? rec.data[cfg.amount_field] : null;
  const amount = typeof v === "number" && v > 0 ? Math.round(v * 100) : null;
  const name = String(rec.data[spec.title_field] ?? "").trim();
  return { amount, title: `${spec.item.name}${name ? ": " + name : ""}`.slice(0, 120) };
}

/**
 * Оплата прошла. Атомарно: второй раз (повтор уведомления от PayPal, двойной клик)
 * ничего не меняет. Запись блока отмечается по настройкам блока, публикуется <блок>.paid.
 */
export async function markPaid(p: Payment, by: { method: PayMethod; provider_ref?: string | null; payer?: string | null }): Promise<boolean> {
  const [u] = await sql()`
    update payments set status = 'paid', method = ${by.method}, provider_ref = ${by.provider_ref ?? null},
      payer = coalesce(${by.payer ?? null}, payer), paid_at = now(), updated_at = now()
    where id = ${p.id} and status <> 'paid' returning *`;
  if (!u) return false;
  const paid = row(u);
  await applyToRecord(paid);
  const payload = { id: paid.record_id, payment: paid.id, amount: paid.amount, currency: paid.currency, method: paid.method, title: paid.title };
  if (paid.block_id && paid.record_id) await publish(`${paid.block_id}.paid`, payload);
  else await publish("payments.paid", payload);
  return true;
}

async function applyToRecord(p: Payment) {
  if (!p.block_id || !p.record_id) return;
  const cfg = (await paySettings()).blocks?.[p.block_id];
  if (!cfg?.paid_field && !cfg?.paid_stage) return;
  const [b] = await sql()`select spec from blocks where id = ${p.block_id}`;
  const spec = b?.spec as BlockSpec | undefined;
  if (!spec) return;
  const field = cfg.paid_field && spec.fields.some((f) => f.key === cfg.paid_field && f.type === "checkbox") ? cfg.paid_field : null;
  const stage = cfg.paid_stage && spec.statuses?.some((s) => s.key === cfg.paid_stage) ? cfg.paid_stage : null;
  const [cur] = await sql()`select stage from block_records where id = ${p.record_id} and block_id = ${p.block_id}`;
  if (!cur) return;
  const patch = field ? { [field]: true } : {};
  await sql()`
    update block_records set data = data || ${sql().json(patch)}, updated_at = now(),
      stage = coalesce(${stage}, stage), stage_at = case when ${stage}::text is not null and stage is distinct from ${stage} then now() else stage_at end
    where id = ${p.record_id}`;
  await publish(`${p.block_id}.updated`, { id: p.record_id, ...(stage ?? cur.stage ? { stage: stage ?? cur.stage } : {}) });
  if (stage && cur.stage !== stage) await publish(`${p.block_id}.status_changed`, { id: p.record_id, from: cur.stage, to: stage });
}

/** Клиент сообщил, что перевёл деньги: владелец сверит с банком. */
export async function claimTransfer(p: Payment): Promise<boolean> {
  const [u] = await sql()`update payments set status = 'claimed', method = 'transfer', updated_at = now() where id = ${p.id} and status = 'pending' returning id`;
  if (!u) return false;
  const payload = { id: p.record_id, payment: p.id, amount: p.amount, currency: p.currency, method: "transfer", title: p.title };
  if (p.block_id && p.record_id) await publish(`${p.block_id}.pay_claimed`, payload);
  else await publish("payments.pay_claimed", payload);
  return true;
}

/** Ручная отметка из админки. Оплаченный платёж не откатывается (возврат денег - в банке/PayPal/Stripe). */
export async function setStatusManually(p: Payment, status: unknown): Promise<{ ok: boolean; error?: string }> {
  if (p.status === "paid") return { ok: false, error: "Платёж уже оплачен - его нельзя изменить. Возврат денег делается в банке, PayPal или Stripe." };
  if (status === "paid") {
    await markPaid(p, { method: p.status === "claimed" ? "transfer" : "manual" });
    return { ok: true };
  }
  if (status === "cancelled" || status === "pending") {
    await sql()`update payments set status = ${status}, updated_at = now() where id = ${p.id} and status <> 'paid'`;
    return { ok: true };
  }
  return { ok: false, error: "Неизвестный статус" };
}

// ---------- PayPal ----------

/** Ссылка на оплату PayPal: только e-mail продавца, без ключей. */
export function paypalUrl(p: Payment, cfg: { email: string; sandbox?: boolean }, base: string): string {
  const host = cfg.sandbox ? "https://www.sandbox.paypal.com" : "https://www.paypal.com";
  const q = new URLSearchParams({
    cmd: "_xclick",
    business: cfg.email,
    item_name: p.title.slice(0, 127),
    amount: (p.amount / 100).toFixed(currencyDigits(p.currency)),
    currency_code: p.currency,
    invoice: p.token,
    no_shipping: "1",
    charset: "utf-8",
    rm: "1",
    return: `${base}/pay/${p.token}?back=paypal`,
    cancel_return: `${base}/pay/${p.token}`,
    notify_url: `${base}/api/payments/paypal`,
  });
  return `${host}/cgi-bin/webscr?${q}`;
}

/**
 * Уведомление PayPal (IPN). Ему не верим на слово: отправляем его обратно в PayPal
 * и принимаем, только если PayPal ответил VERIFIED. Плюс проверки: деньги пришли
 * на наш e-mail, сумма и валюта совпадают, платёж завершён.
 */
export async function handlePaypalIpn(raw: string): Promise<{ ok: boolean; reason?: string }> {
  const cfg = (await paySettings()).paypal;
  if (!cfg) return { ok: false, reason: "PayPal не настроен" };
  const f = new URLSearchParams(raw);
  const verifyUrl = cfg.sandbox ? "https://ipnpb.sandbox.paypal.com/cgi-bin/webscr" : "https://ipnpb.paypal.com/cgi-bin/webscr";
  let verdict = "";
  try {
    const res = await net.fetch(verifyUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "cms-ipn/1.0" },
      body: "cmd=_notify-validate&" + raw,
      signal: AbortSignal.timeout(20_000),
    });
    verdict = (await res.text()).trim();
  } catch {
    return { ok: false, reason: "PayPal недоступен" };
  }
  if (verdict !== "VERIFIED") return { ok: false, reason: "PayPal не подтвердил уведомление" };
  if ((f.get("test_ipn") === "1") !== !!cfg.sandbox) return { ok: false, reason: "Тестовое уведомление для рабочего режима (или наоборот)" };
  const receiver = (f.get("receiver_email") || f.get("business") || "").toLowerCase();
  if (receiver !== cfg.email.toLowerCase()) return { ok: false, reason: "Деньги ушли на другой e-mail" };
  if (f.get("payment_status") !== "Completed") return { ok: false, reason: `Статус PayPal: ${f.get("payment_status") ?? "?"}` };
  const p = await getPayment(f.get("invoice") ?? "");
  if (!p) return { ok: false, reason: "Платёж не найден" };
  if (toMinor(f.get("mc_gross")) !== p.amount || f.get("mc_currency") !== p.currency) return { ok: false, reason: "Сумма или валюта не совпадают" };
  if (p.status === "paid") return { ok: true };
  const txn = f.get("txn_id");
  if (!txn) return { ok: false, reason: "Нет номера транзакции" };
  const [used] = await sql()`select 1 from payments where method = 'paypal' and provider_ref = ${txn}`;
  if (used) return { ok: false, reason: "Эта транзакция PayPal уже засчитана другому платежу" };
  await markPaid(p, { method: "paypal", provider_ref: txn, payer: f.get("payer_email") });
  return { ok: true };
}

// ---------- Stripe ----------

/** Страница оплаты Stripe для платежа. Возвращает адрес, куда отправить клиента. */
export async function stripeCheckout(p: Payment, base: string): Promise<string> {
  const key = await getSecret(null, "stripe_key");
  if (!key || !(await paySettings()).stripe) throw new PayError("Оплата через Stripe не подключена");
  const s = await stripeCall(key, "/checkout/sessions", {
    mode: "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": p.currency.toLowerCase(),
    // Stripe считает в мельчайших единицах валюты: у JPY это иена, у USD цент, у KWD филс.
    "line_items[0][price_data][unit_amount]": String(providerAmount(p.amount, p.currency)),
    "line_items[0][price_data][product_data][name]": p.title,
    client_reference_id: p.token,
    "metadata[payment]": p.token,
    success_url: `${base}/pay/${p.token}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/pay/${p.token}`,
  });
  await sql()`update payments set stripe_session = ${String(s.id)}, updated_at = now() where id = ${p.id}`;
  return String(s.url);
}

/** Проверить у Stripe, оплачена ли сессия этого платежа. */
export async function stripeSync(p: Payment, sessionId?: string | null, session?: Record<string, unknown>): Promise<boolean> {
  if (p.status === "paid") return true;
  const id = sessionId || p.stripe_session;
  let s = session;
  if (!s) {
    if (!id || !/^cs_[A-Za-z0-9_]{10,200}$/.test(id)) return false;
    const key = await getSecret(null, "stripe_key");
    if (!key) return false;
    try {
      s = await stripeCall(key, `/checkout/sessions/${id}`);
    } catch {
      return false;
    }
  }
  if (s.client_reference_id !== p.token) return false;
  if (s.payment_status !== "paid") return false;
  if (Number(s.amount_total) !== providerAmount(p.amount, p.currency) || String(s.currency).toUpperCase() !== p.currency) return false;
  const ref = (typeof s.payment_intent === "string" ? s.payment_intent : null) ?? String(s.id);
  const email = (s.customer_details as { email?: string } | undefined)?.email ?? null;
  await markPaid(p, { method: "stripe", provider_ref: ref, payer: email });
  return true;
}

/** Подпись вебхука Stripe: HMAC-SHA256 от "t.тело" секретом whsec_…, не старше 5 минут. */
export function verifyStripeSignature(raw: string, header: string, secret: string, now = Date.now()): boolean {
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=", 2) as [string, string]).filter((x) => x.length === 2));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > 300) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${raw}`).digest("hex");
  const sigs = header.split(",").filter((kv) => kv.startsWith("v1=")).map((kv) => kv.slice(3));
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

export async function handleStripeWebhook(raw: string, sig: string): Promise<{ ok: boolean; reason?: string }> {
  const secret = await getSecret(null, "stripe_webhook");
  if (!secret) return { ok: false, reason: "Вебхук не настроен" };
  if (!verifyStripeSignature(raw, sig, secret)) return { ok: false, reason: "Неверная подпись" };
  let ev: { type?: string; data?: { object?: Record<string, unknown> } };
  try {
    ev = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "Неверный JSON" };
  }
  if (ev.type !== "checkout.session.completed" && ev.type !== "checkout.session.async_payment_succeeded") return { ok: true };
  const s = ev.data?.object ?? {};
  const p = await getPayment(String(s.client_reference_id ?? ""));
  if (!p) return { ok: true, reason: "Платёж не найден" };
  await stripeSync(p, null, s);
  return { ok: true };
}

// ---------- адрес сайта ----------

/** Адрес сайта для ссылок возврата: домен из переноса на сервер, иначе адрес запроса. */
export async function siteBase(h: Headers): Promise<string> {
  const domain = (await getSettings()).deploy?.domain;
  if (domain) return `https://${domain}`;
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "localhost").split(",")[0].trim();
  const proto = (h.get("x-forwarded-proto") ?? "http").split(",")[0].trim();
  return `${proto === "https" ? "https" : "http"}://${host}`;
}
