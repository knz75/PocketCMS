import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { installBlocks, saveDeclarativeBlock, setBlockStatus } from "@/core/registry";
import { getRecord, saveRecord } from "@/core/declarative/records";
import { setSetting } from "@/core/db/settings";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

// Свои ключ и папка данных; сеть (PayPal, Stripe, ИИ) подменена - никуда не ходим.
process.env.SECRETS_KEY = crypto.randomBytes(32).toString("base64");
process.env.CMS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cms-pay-test-"));

const structured = vi.fn();
vi.mock("@/core/llm", () => ({ structured: (...a: unknown[]) => structured(...a) }));

const pay = await import("@/core/payments");
const { planPayments, applyPlan } = await import("@/core/payments/ai");
const { getSecret } = await import("@/core/secrets");
const rules = await import("@/core/notify/rules");
const channels = await import("@/core/notify/channels");

const repairs: BlockSpec = {
  format: 1, id: "repairs", title: "Ремонты", version: "1.0.0", item: { name: "Ремонт", plural: "Ремонты" },
  fields: [
    { key: "work", label: "Работа", type: "text", required: true },
    { key: "price", label: "Цена", type: "number" },
    { key: "paid", label: "Оплачено", type: "checkbox" },
    { key: "note", label: "Заметка", type: "text" },
  ],
  title_field: "work",
  statuses: [{ key: "new", label: "Принят" }, { key: "done", label: "Готов" }, { key: "closed", label: "Оплачен" }],
};
const visits: BlockSpec = {
  format: 1, id: "visits", title: "Запись", version: "1.0.0", item: { name: "Запись", plural: "Записи" },
  fields: [{ key: "name", label: "Имя", type: "text", required: true }, { key: "phone", label: "Телефон", type: "phone", required: true }],
  title_field: "name",
  form: { title: "Запись на ремонт", fields: ["name", "phone"] },
};

/** Подмена сети: обработчик по адресу, все запросы записываются. */
const calls: { url: string; init?: RequestInit }[] = [];
let route: (url: string, init?: RequestInit) => Response = () => new Response("нет", { status: 500 });
pay.net.fetch = async (url, init) => {
  calls.push({ url, init });
  return route(url, init);
};
const jsonRes = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });

const events = async (type: string) => (await sql()`select payload from events where type = ${type} order by id`).map((r) => r.payload as Record<string, unknown>);

describe("оплата", () => {
  useTestDb();
  let recId = "";
  beforeAll(async () => {
    await setSetting("install_done", true);
    await setSetting("currency", "PLN");
    await installBlocks(["payments"]);
    for (const b of [repairs, visits]) {
      await saveDeclarativeBlock(specToManifest(b), b);
      await setBlockStatus(b.id, "active");
    }
    const r = await saveRecord(repairs, { data: { work: "Замена тормозов", price: 350.5 } });
    if (!r.ok) throw new Error("запись");
    recId = r.id;
  });
  beforeEach(() => {
    calls.length = 0;
    structured.mockReset();
  });

  it("деньги и счёт: суммы в грошах, IBAN с контрольной суммой", () => {
    expect(pay.toMinor("1 200,50")).toBe(120050);
    expect(pay.toMinor(0)).toBeNull();
    expect(pay.toMinor("abc")).toBeNull();
    expect(pay.fmtMoney(35050, "PLN").replace(/\u00a0/g, " ")).toBe("350,50 zł");
    expect(pay.fmtMoney(123500, "JPY", "ja")).toBe("￥1,235");
    expect(pay.cleanIban("PL61 1090 1014 0000 0712 1981 2874")).toBe("PL61109010140000071219812874");
    expect(pay.cleanIban("61109010140000071219812874")).toBe("PL61109010140000071219812874");
    expect(pay.cleanIban("PL62 1090 1014 0000 0712 1981 2874")).toBeNull();
    expect(pay.fmtIban("PL61109010140000071219812874")).toBe("61 1090 1014 0000 0712 1981 2874");
  });

  it("способы: проверка e-mail PayPal, реквизитов, ключа Stripe (ключ не в настройках, а зашифрован)", async () => {
    expect(await pay.anyMethod()).toBe(false);
    expect((await pay.savePaypal({ email: "не почта" })).ok).toBe(false);
    expect((await pay.savePaypal({ email: "Shop@Example.com" })).ok).toBe(true);
    const bad = await pay.saveTransfer({ name: "", iban: "PL00 1234" });
    expect(bad.errors?.map((e) => e.field)).toEqual(["name", "iban"]);
    expect((await pay.saveTransfer({ name: "Jan Kowalski", blik_phone: "+48 600 100 200" })).ok).toBe(true);

    expect((await pay.saveStripe({ key: "pk_live_abcdefghijklmnop" })).error).toMatch(/публикуемый/);
    route = () => jsonRes({ error: { message: "Invalid API Key" } }, 401);
    expect((await pay.saveStripe({ key: "sk_test_abcdefghijklmnop" })).error).toMatch(/не принял ключ/);
    route = (url) => (url.endsWith("/account") ? jsonRes({ business_profile: { name: "Autoserwis" } }) : jsonRes({ data: [] }));
    expect(await pay.saveStripe({ key: "sk_test_abcdefghijklmnop" })).toEqual({ ok: true });
    expect(calls[0].init?.headers).toMatchObject({ authorization: "Bearer sk_test_abcdefghijklmnop" });
    const info = await pay.methodsInfo();
    expect(info.stripe).toMatchObject({ mode: "test", account: "Autoserwis", key_end: "mnop" });
    expect(JSON.stringify(await sql()`select value from settings where key = 'payments'`)).not.toContain("sk_test");
    expect(await getSecret(null, "stripe_key")).toBe("sk_test_abcdefghijklmnop");
    expect(await pay.anyMethod()).toBe(true);
  });

  it("блок «Оплата» выключен - новые оплаты не принимаются", async () => {
    await setBlockStatus("payments", "inactive");
    expect(await pay.anyMethod()).toBe(false);
    await setBlockStatus("payments", "active");
    expect(await pay.anyMethod()).toBe(true);
  });

  it("оплата в блоке: проверка полей; после оплаты - галочка, статус и события, повтор ничего не меняет", async () => {
    const bad = pay.cleanBlockPay(repairs, { amount_field: "work", paid_field: "price", paid_stage: "ghost", form_amount: "50" });
    expect(bad.ok ? [] : bad.errors.map((e) => e.field)).toEqual(["amount_field", "paid_field", "paid_stage", "form_amount"]);
    expect((await pay.saveBlockPay(repairs, { amount_field: "price", paid_field: "paid", paid_stage: "closed" })).ok).toBe(true);

    const rec = (await getRecord(repairs, recId))!;
    const def = await pay.recordDefaults(repairs, rec);
    expect(def).toEqual({ amount: 35050, title: "Ремонт: Замена тормозов" });
    const c = await pay.createPayment({ ...def, block_id: "repairs", record_id: recId });
    if (!c.ok) throw new Error("платёж");
    expect(c.payment).toMatchObject({ amount: 35050, currency: "PLN", status: "pending" });
    expect(c.payment.token).toMatch(/^[A-Za-z0-9_-]{24}$/);

    expect(await pay.markPaid(c.payment, { method: "manual" })).toBe(true);
    expect(await pay.markPaid(c.payment, { method: "manual" })).toBe(false);
    const after = (await getRecord(repairs, recId))!;
    expect(after.data.paid).toBe(true);
    expect(after.data.work).toBe("Замена тормозов");
    expect(after.stage).toBe("closed");
    expect(await events("repairs.paid")).toEqual([expect.objectContaining({ id: recId, amount: 35050, method: "manual" })]);
    expect(await events("repairs.status_changed")).toEqual([expect.objectContaining({ id: recId, to: "closed" })]);
    const again = await pay.setStatusManually((await pay.getPayment(c.payment.token))!, "cancelled");
    expect(again.error).toMatch(/уже оплачен/);
  });

  it("перевод: клиент сообщает об оплате, владелец подтверждает", async () => {
    const c = await pay.createPayment({ title: "Диагностика", amount: "120" });
    if (!c.ok) throw new Error();
    expect(await pay.claimTransfer(c.payment)).toBe(true);
    expect(await pay.claimTransfer(c.payment)).toBe(false);
    const p = (await pay.getPayment(c.payment.token))!;
    expect(p.status).toBe("claimed");
    expect((await events("payments.pay_claimed")).at(-1)).toMatchObject({ payment: p.id, amount: 12000 });
    expect((await pay.setStatusManually(p, "paid")).ok).toBe(true);
    expect((await pay.getPayment(p.token))!).toMatchObject({ status: "paid", method: "transfer" });
  });

  it("PayPal: ссылка без ключей; уведомление принимается, только если PayPal его подтвердил и всё совпадает", async () => {
    const c = await pay.createPayment({ title: "Масло", amount: "99,90", block_id: "repairs", record_id: recId });
    if (!c.ok) throw new Error();
    const p = c.payment;
    const url = new URL(pay.paypalUrl(p, { email: "shop@example.com" }, "https://moy-servis.pl"));
    expect(url.origin).toBe("https://www.paypal.com");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      cmd: "_xclick", business: "shop@example.com", amount: "99.90", currency_code: "PLN", invoice: p.token,
      notify_url: "https://moy-servis.pl/api/payments/paypal", return: `https://moy-servis.pl/pay/${p.token}?back=paypal`,
    });

    const ipn = (o: Record<string, string>) =>
      new URLSearchParams({ receiver_email: "shop@example.com", payment_status: "Completed", invoice: p.token, mc_gross: "99.90", mc_currency: "PLN", txn_id: "TXN1", payer_email: "klient@mail.pl", ...o }).toString();
    route = () => new Response("INVALID");
    expect((await pay.handlePaypalIpn(ipn({}))).reason).toMatch(/не подтвердил/);
    route = () => new Response("VERIFIED");
    expect((await pay.handlePaypalIpn(ipn({ receiver_email: "thief@example.com" }))).reason).toMatch(/другой e-mail/);
    expect((await pay.handlePaypalIpn(ipn({ mc_gross: "9.99" }))).reason).toMatch(/Сумма/);
    expect((await pay.handlePaypalIpn(ipn({ payment_status: "Pending" }))).ok).toBe(false);
    expect((await pay.handlePaypalIpn(ipn({ test_ipn: "1" }))).ok).toBe(false);
    expect((await pay.getPayment(p.token))!.status).toBe("pending");

    expect(await pay.handlePaypalIpn(ipn({}))).toEqual({ ok: true });
    // PayPal получил ровно то же уведомление обратно на проверку
    expect(String(calls.at(-1)!.init!.body)).toBe("cmd=_notify-validate&" + ipn({}));
    expect(calls.at(-1)!.url).toBe("https://ipnpb.paypal.com/cgi-bin/webscr");
    expect((await pay.getPayment(p.token))!).toMatchObject({ status: "paid", method: "paypal", provider_ref: "TXN1", payer: "klient@mail.pl" });
    expect(await pay.handlePaypalIpn(ipn({}))).toEqual({ ok: true }); // повтор от PayPal

    // та же транзакция не оплатит второй платёж
    const c2 = await pay.createPayment({ title: "Масло", amount: "99,90" });
    if (!c2.ok) throw new Error();
    const r2 = await pay.handlePaypalIpn(ipn({ invoice: c2.payment.token }));
    expect(r2.reason).toMatch(/уже засчитана/);
  });

  it("Stripe: страница оплаты создаётся с суммой из платежа; оплачено - только если Stripe подтвердил ту же сумму", async () => {
    const c = await pay.createPayment({ title: "Колодки", amount: "200" });
    if (!c.ok) throw new Error();
    const p = c.payment;
    route = () => jsonRes({ id: "cs_test_abcdefghijkl", url: "https://checkout.stripe.com/c/pay/cs_test_abcdefghijkl" });
    expect(await pay.stripeCheckout(p, "https://moy-servis.pl")).toBe("https://checkout.stripe.com/c/pay/cs_test_abcdefghijkl");
    const form = Object.fromEntries(new URLSearchParams(String(calls[0].init!.body)));
    expect(form).toMatchObject({
      mode: "payment", "line_items[0][price_data][unit_amount]": "20000", "line_items[0][price_data][currency]": "pln",
      client_reference_id: p.token, success_url: `https://moy-servis.pl/pay/${p.token}?session_id={CHECKOUT_SESSION_ID}`,
    });
    const stored = (await pay.getPayment(p.token))!;
    expect(stored.stripe_session).toBe("cs_test_abcdefghijkl");

    const session = (o: Record<string, unknown>) => ({ id: "cs_test_abcdefghijkl", client_reference_id: p.token, payment_status: "paid", amount_total: 20000, currency: "pln", payment_intent: "pi_1", ...o });
    route = () => jsonRes(session({ payment_status: "unpaid" }));
    expect(await pay.stripeSync(stored)).toBe(false);
    route = () => jsonRes(session({ amount_total: 100 }));
    expect(await pay.stripeSync(stored)).toBe(false);
    route = () => jsonRes(session({ client_reference_id: "чужой" }));
    expect(await pay.stripeSync(stored, "cs_test_othersession1")).toBe(false);
    expect(await pay.stripeSync(stored, "../../account")).toBe(false);
    route = () => jsonRes(session({ customer_details: { email: "k@mail.pl" } }));
    expect(await pay.stripeSync(stored)).toBe(true);
    expect((await pay.getPayment(p.token))!).toMatchObject({ status: "paid", method: "stripe", provider_ref: "pi_1", payer: "k@mail.pl" });
  });

  it("Stripe: вебхук только с верной и свежей подписью", async () => {
    const secret = "whsec_testsecretabcdef";
    route = (url) => (url.endsWith("/account") ? jsonRes({}) : jsonRes({ data: [] }));
    expect((await pay.saveStripe({ webhook_secret: secret })).ok).toBe(true);
    const c = await pay.createPayment({ title: "Шины", amount: "800" });
    if (!c.ok) throw new Error();
    const body = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: "cs_x", client_reference_id: c.payment.token, payment_status: "paid", amount_total: 80000, currency: "pln", payment_intent: "pi_wh" } } });
    const t = Math.floor(Date.now() / 1000);
    const sign = (ts: number, sec = secret) => `t=${ts},v1=${crypto.createHmac("sha256", sec).update(`${ts}.${body}`).digest("hex")}`;
    expect((await pay.handleStripeWebhook(body, sign(t, "whsec_wrongsecret123"))).ok).toBe(false);
    expect((await pay.handleStripeWebhook(body, sign(t - 3600))).ok).toBe(false);
    expect((await pay.handleStripeWebhook(body.replace("80000", "100"), sign(t))).ok).toBe(false);
    expect((await pay.getPayment(c.payment.token))!.status).toBe("pending");
    expect((await pay.handleStripeWebhook(body, sign(t))).ok).toBe(true);
    expect((await pay.getPayment(c.payment.token))!).toMatchObject({ status: "paid", provider_ref: "pi_wh" });
  });

  it("предоплата после формы на сайте: в ответе ссылка на оплату", async () => {
    expect((await pay.saveBlockPay(visits, { form_amount: "50" })).ok).toBe(true);
    const { POST } = await import("@/app/api/forms/[id]/route");
    const res = await POST(
      new Request("http://x/api/forms/visits", { method: "POST", headers: { "x-forwarded-for": "9.9.9.9" }, body: JSON.stringify({ data: { name: "Анна", phone: "+48 500 600 700" }, _hp: "", _t: 8000 }) }),
      { params: Promise.resolve({ id: "visits" }) }
    );
    const r = await res.json();
    expect(r.pay_url).toMatch(/^\/pay\/[A-Za-z0-9_-]{24}$/);
    const p = (await pay.getPayment(r.pay_url.slice(5)))!;
    expect(p).toMatchObject({ amount: 5000, title: "Запись на ремонт: Анна", block_id: "visits", status: "pending" });
  });

  it("уведомление «оплата получена»: сумма и способ в сообщении", async () => {
    channels.senders.telegram = async () => {};
    await rules.collect();
    await sql()`delete from rules`;
    expect((await rules.saveRule({ block_id: "repairs", event: "paid", channel: "telegram", target: "777001" })).ok).toBe(true);
    const r2 = await saveRecord(repairs, { data: { work: "Развал-схождение", price: 150 } });
    if (!r2.ok) throw new Error();
    const c = await pay.createPayment({ title: "Развал", amount: 15000, block_id: "repairs", record_id: r2.id });
    if (!c.ok) throw new Error();
    await pay.markPaid(c.payment, { method: "paypal", provider_ref: "TXN-N" });
    expect(await rules.collect()).toBe(1);
    const [n] = await sql()`select subject, body from notifications order by id desc limit 1`;
    expect(n.subject).toBe("Ремонты: оплачено 150 PLN (PayPal) - Развал-схождение");
    expect(n.body).toMatch(/^💰/);
  });

  it("ИИ-помощник: выдуманные реквизиты и чужие поля отбрасываются; применяет только проверенное", async () => {
    const text = "Автосервис. Плачу BLIK, телефон +48 600 100 200, получатель Jan Kowalski. Ремонт после оплаты отмечать оплаченным, при записи с сайта предоплата 30 zł";
    structured.mockResolvedValueOnce({
      ok: true,
      data: {
        say: "Предлагаю BLIK и Stripe.",
        methods: { paypal: true, transfer: true, stripe: true },
        paypal_email: "invented@shop.pl",
        transfer: { name: "Jan Kowalski", iban: "PL61109010140000071219812874", bank: null, blik_phone: "+48 600 100 200" },
        blocks: [
          { block: "repairs", amount_field: "price", paid_field: "paid", paid_stage: "nonexistent", form_amount: null },
          { block: "visits", amount_field: null, paid_field: null, paid_stage: null, form_amount: 30 },
          { block: "ghost", amount_field: null, paid_field: null, paid_stage: null, form_amount: 10 },
        ],
        notify: [{ block: "repairs", event: "paid" }, { block: "ghost", event: "paid" }],
        steps: ["Зарегистрируйтесь в Stripe"],
      },
    });
    const r = await planPayments(text);
    if (!r.ok) throw new Error(r.error);
    expect(r.plan.paypal_email).toBeNull();
    expect(r.plan.transfer).toEqual({ name: "Jan Kowalski", iban: null, bank: null, blik_phone: "+48 600 100 200" });
    expect(r.plan.blocks).toEqual([
      { block: "repairs", amount_field: "price", paid_field: "paid", paid_stage: null, form_amount: null },
      { block: "visits", amount_field: null, paid_field: null, paid_stage: null, form_amount: 30 },
    ]);
    expect(r.plan.notify).toEqual([{ block: "repairs", event: "paid" }]);
    expect(r.dropped.join(" ")).toMatch(/e-mail PayPal/);
    // ИИ получил список блоков с ключами полей, но не ключи и пароли
    const prompt = JSON.stringify(structured.mock.calls[0][0]);
    expect(prompt).toContain("price (Цена, число)");
    expect(prompt).not.toContain("sk_test");

    // Браузер мог подменить план - сервер проверяет заново
    const forged = { ...r.plan, paypal_email: "evil@x.pl", blocks: [...r.plan.blocks, { block: "repairs", amount_field: "note", paid_field: null, paid_stage: null, form_amount: null }] };
    await setSetting("notify", { telegram_chat: "777001" });
    const { setSecret } = await import("@/core/secrets");
    await setSecret(null, "telegram_token", "123:TEST");
    const a = await applyPlan(forged, text);
    expect(a.errors).toEqual([]);
    expect((await pay.methodsInfo()).paypal?.email).toBe("shop@example.com"); // не тронут
    expect((await pay.methodsInfo()).blocks.visits).toEqual({ amount_field: null, paid_field: null, paid_stage: null, form_amount: 3000 });
    expect((await pay.methodsInfo()).transfer?.blik_phone).toBe("+48 600 100 200");
    expect(a.done.join(" ").replace(/\u00a0/g, " ")).toMatch(/предоплата 30 zł/);
  });

  it("платежи входят в резервную копию и восстанавливаются", async () => {
    const { createBackup, restoreBackup } = await import("@/core/backup");
    const before = (await sql()`select token, status, record_id from payments order by token`).map((r) => ({ ...r }));
    const buf = await createBackup({ password: "pw-123456789" });
    await sql()`delete from payments`;
    await restoreBackup(buf, "pw-123456789");
    expect((await sql()`select token, status, record_id from payments order by token`).map((r) => ({ ...r }))).toEqual(before);
    expect(await getSecret(null, "stripe_key")).toBe("sk_test_abcdefghijklmnop");
  });

  it("ИИ не подключён - понятная ошибка", async () => {
    structured.mockResolvedValueOnce({ ok: false, reason: "disabled", error: "off" });
    const r = await planPayments("хочу принимать оплату");
    expect(r.ok ? "" : r.error).toMatch(/ИИ не подключён/);
  });
});
