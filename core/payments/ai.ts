import "server-only";
import { sql } from "../db/pg";
import { structured } from "../llm";
import type { BlockSpec } from "../declarative/spec";
import type { BlockPay } from "../db/settings";
import { cleanBlockPay, currency, EMAIL, fmtMoney, methodsInfo, saveBlockPay, savePaypal, saveTransfer } from ".";
import { channelsInfo } from "../notify/channels";
import { saveRule } from "../notify/rules";

// ИИ-помощник оплаты: владелец рассказывает своими словами, как берёт деньги,
// модель предлагает план (способы, оплата в блоках, уведомления, шаги вне сайта).
// План проверяет код ядра и показывает владельцу; применяет только владелец кнопкой.
// Ключи и пароли ИИ не получает и не заполняет: e-mail PayPal и реквизиты - только
// если владелец сам написал их в сообщении.

export interface PayPlan {
  say: string;
  methods: { paypal: boolean; transfer: boolean; stripe: boolean };
  paypal_email: string | null;
  transfer: { name: string; iban: string | null; bank: string | null; blik_phone: string | null } | null;
  blocks: ({ block: string } & BlockPay)[];
  /** Сообщать владельцу об оплате (по блокам) */
  notify: { block: string; event: "paid" | "pay_claimed" }[];
  /** Что сделать вне сайта: зарегистрироваться, найти ключ… */
  steps: string[];
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["say", "methods", "paypal_email", "transfer", "blocks", "notify", "steps"],
  properties: {
    say: { type: "string" },
    methods: {
      type: "object",
      additionalProperties: false,
      required: ["paypal", "transfer", "stripe"],
      properties: { paypal: { type: "boolean" }, transfer: { type: "boolean" }, stripe: { type: "boolean" } },
    },
    paypal_email: { type: ["string", "null"] },
    transfer: {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["name", "iban", "bank", "blik_phone"],
      properties: { name: { type: "string" }, iban: { type: ["string", "null"] }, bank: { type: ["string", "null"] }, blik_phone: { type: ["string", "null"] } },
    },
    blocks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["block", "amount_field", "paid_field", "paid_stage", "form_amount"],
        properties: {
          block: { type: "string" },
          amount_field: { type: ["string", "null"] },
          paid_field: { type: ["string", "null"] },
          paid_stage: { type: ["string", "null"] },
          form_amount: { type: ["number", "null"] },
        },
      },
    },
    notify: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["block", "event"],
        properties: { block: { type: "string" }, event: { type: "string", enum: ["paid", "pay_claimed"] } },
      },
    },
    steps: { type: "array", items: { type: "string" } },
  },
};

function system(cur: string) {
  return `Ты помогаешь владельцу малого бизнеса настроить приём оплаты на его сайте (CMS). Отвечай по-русски, просто, без терминов.
Способы оплаты в CMS:
- paypal: нужен только e-mail аккаунта PayPal (лучше бизнес-аккаунт). Клиент платит на сайте PayPal. Комиссия выше, чем у местных систем.
- transfer: перевод на счёт и/или BLIK по номеру телефона. Подключать ничего не надо, но оплату владелец проверяет в банке и подтверждает в админке.
- stripe: карты, BLIK, Przelewy24, Apple/Google Pay. Нужна регистрация в Stripe и секретный ключ (sk_live_…), его владелец вставит сам. Сайт сам узнаёт, что деньги пришли.
Валюта сайта: ${cur}.
Оплата в блоках (blocks): для блока можно указать
- amount_field: числовое поле записи, откуда брать сумму для ссылки на оплату;
- paid_field: поле-галочка, которая ставится после оплаты (например «Оплачено»);
- paid_stage: статус записи после оплаты;
- form_amount: предоплата сразу после формы на сайте, сумма в основной валюте (например 50). Только для блоков с формой и только если владелец сам назвал фиксированную сумму.
Используй только блоки, поля и статусы из списка ниже - ключи (key) ровно как там. Не выдумывай.
notify: сообщать владельцу об оплате ("paid") или о том, что клиент сообщил о переводе ("pay_claimed") - по блокам, где есть оплата.
НИКОГДА не выдумывай e-mail PayPal, номер счёта, телефон или имя получателя: заполняй paypal_email и transfer только если владелец сам написал их в сообщении, иначе null.
steps: короткий список конкретных действий, которые владелец должен сделать сам вне сайта или в разделе «Оплата» (зарегистрироваться, вставить ключ, проверить тестовым платежом). Не больше 7 пунктов.
say: 1-3 предложения - что ты предлагаешь и почему.`;
}

async function context() {
  const blocks = await sql()`select id, spec from blocks where kind = 'declarative' and spec is not null and status = 'active' order by title`;
  const info = await methodsInfo();
  const list = blocks.map((b) => {
    const s = b.spec as BlockSpec;
    const fields = s.fields.filter((f) => f.type === "number" || f.type === "checkbox").map((f) => `${f.key} (${f.label}, ${f.type === "number" ? "число" : "галочка"})`);
    return `- ${s.id} «${s.title}»${s.form ? ", есть форма на сайте" : ""}; поля: ${fields.join(", ") || "нет подходящих"}; статусы: ${s.statuses?.map((x) => `${x.key} (${x.label})`).join(", ") || "нет"}`;
  });
  const now = [
    info.paypal ? `PayPal подключён (${info.paypal.email})` : "PayPal не подключён",
    info.transfer ? "перевод/BLIK настроен" : "перевод не настроен",
    info.stripe ? `Stripe подключён (${info.stripe.mode === "test" ? "тестовый режим" : "рабочий"})` : "Stripe не подключён",
  ].join("; ");
  return { text: `Блоки сайта:\n${list.join("\n") || "(нет блоков)"}\nСейчас: ${now}.`, specs: new Map(blocks.map((b) => [b.id as string, b.spec as BlockSpec])) };
}

/** Проверить план модели: всё, чего нет в блоках, отбрасывается; выдуманные реквизиты не пропускаются. */
export function cleanPlan(raw: PayPlan, specs: Map<string, BlockSpec>, userText: string): { plan: PayPlan; dropped: string[] } {
  const dropped: string[] = [];
  const said = userText.toLowerCase().replace(/\s/g, "");
  const mentioned = (v: string | null) => !!v && said.includes(v.toLowerCase().replace(/\s/g, ""));
  let paypal_email = raw.paypal_email?.trim() || null;
  if (paypal_email && (!EMAIL.test(paypal_email) || !mentioned(paypal_email))) {
    dropped.push("e-mail PayPal (его нужно вписать самому)");
    paypal_email = null;
  }
  let transfer = raw.transfer;
  if (transfer) {
    const iban = mentioned(transfer.iban) ? transfer.iban : null;
    const blik = mentioned(transfer.blik_phone) ? transfer.blik_phone : null;
    const name = transfer.name && mentioned(transfer.name) ? transfer.name : "";
    if ((transfer.iban && !iban) || (transfer.blik_phone && !blik)) dropped.push("реквизиты, которых не было в сообщении");
    transfer = name && (iban || blik) ? { name, iban, bank: transfer.bank, blik_phone: blik } : null;
  }
  const blocks: PayPlan["blocks"] = [];
  for (const b of raw.blocks ?? []) {
    const spec = specs.get(b.block);
    if (!spec) {
      dropped.push(`блок «${b.block}»`);
      continue;
    }
    // Поля и статусы, которых нет, - убрать по одному, а не весь блок.
    const cfg: BlockPay = {
      amount_field: spec.fields.some((f) => f.key === b.amount_field && f.type === "number") ? b.amount_field : null,
      paid_field: spec.fields.some((f) => f.key === b.paid_field && f.type === "checkbox") ? b.paid_field : null,
      paid_stage: spec.statuses?.some((s) => s.key === b.paid_stage) ? b.paid_stage : null,
      form_amount: spec.form && typeof b.form_amount === "number" && b.form_amount > 0 ? b.form_amount : null,
    };
    if ((b.amount_field && !cfg.amount_field) || (b.paid_field && !cfg.paid_field) || (b.paid_stage && !cfg.paid_stage)) dropped.push(`лишние поля в блоке «${spec.title}»`);
    if (cfg.amount_field || cfg.paid_field || cfg.paid_stage || cfg.form_amount) blocks.push({ block: spec.id, ...cfg });
  }
  const payBlocks = new Set(blocks.map((b) => b.block));
  const notify = (raw.notify ?? []).filter((n) => payBlocks.has(n.block) && (n.event === "paid" || n.event === "pay_claimed"));
  return {
    plan: {
      say: String(raw.say ?? "").slice(0, 600),
      methods: { paypal: !!raw.methods?.paypal, transfer: !!raw.methods?.transfer, stripe: !!raw.methods?.stripe },
      paypal_email,
      transfer,
      blocks,
      notify: notify.filter((n, i) => notify.findIndex((x) => x.block === n.block && x.event === n.event) === i),
      steps: (raw.steps ?? []).map((s) => String(s).slice(0, 300)).slice(0, 7),
    },
    dropped,
  };
}

export async function planPayments(text: string): Promise<{ ok: true; plan: PayPlan; dropped: string[] } | { ok: false; error: string }> {
  const msg = text.trim().slice(0, 2000);
  if (msg.length < 5) return { ok: false, error: "Расскажите хотя бы парой предложений, как вы берёте деньги" };
  const cur = await currency();
  const ctx = await context();
  const r = await structured<PayPlan>({
    system: system(cur),
    messages: [{ role: "user", content: `${ctx.text}\n\nВладелец пишет: ${msg}` }],
    schema: SCHEMA,
    operation: "payments_plan",
  });
  if (!r.ok) return { ok: false, error: r.reason === "disabled" ? "ИИ не подключён - его можно подключить кнопкой «ИИ» вверху" : `ИИ не справился: ${r.error.slice(0, 200)}` };
  return { ok: true, ...cleanPlan(r.data, ctx.specs, msg) };
}

/** Применить план (кнопкой владельца). План проверяется заново - браузеру не доверяем. */
export async function applyPlan(raw: unknown, userText: string): Promise<{ ok: boolean; done: string[]; errors: string[] }> {
  const ctx = await context();
  const { plan } = cleanPlan(raw as PayPlan, ctx.specs, userText);
  const done: string[] = [];
  const errors: string[] = [];
  if (plan.paypal_email) {
    const r = await savePaypal({ email: plan.paypal_email });
    if (r.ok) done.push(`PayPal: ${plan.paypal_email}`);
    else errors.push(r.error!);
  }
  if (plan.transfer) {
    const r = await saveTransfer(plan.transfer);
    if (r.ok) done.push("реквизиты для перевода");
    else errors.push(...(r.errors ?? []).map((e) => e.message));
  }
  const cur = await currency();
  for (const b of plan.blocks) {
    const spec = ctx.specs.get(b.block)!;
    const cfg = { ...b, form_amount: b.form_amount ?? null };
    const c = cleanBlockPay(spec, cfg);
    if (!c.ok) {
      errors.push(...c.errors.map((e) => `${spec.title}: ${e.message}`));
      continue;
    }
    await saveBlockPay(spec, cfg);
    done.push(`оплата в блоке «${spec.title}»${c.cfg.form_amount ? ` (предоплата ${fmtMoney(c.cfg.form_amount, cur)})` : ""}`);
  }
  if (plan.notify.length) {
    const ch = await channelsInfo();
    const email = "from" in ch.email ? ch.email.from : null;
    const target = ch.telegram.connected && ch.telegram.chat ? { channel: "telegram", target: ch.telegram.chat } : email ? { channel: "email", target: email } : null;
    if (!target) errors.push("Уведомления об оплате не созданы: сначала подключите Telegram или почту в «Уведомлениях»");
    else
      for (const n of plan.notify) {
        const r = await saveRule({ block_id: n.block, event: n.event, ...target, enabled: true });
        if (r.ok) done.push(`уведомление: ${ctx.specs.get(n.block)!.title} - ${n.event === "paid" ? "оплата получена" : "клиент сообщил о переводе"}`);
        else if (!r.errors.some((e) => e.message === "Такое правило уже есть")) errors.push(...r.errors.map((e) => e.message));
      }
  }
  return { ok: !errors.length, done, errors };
}
