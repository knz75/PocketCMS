import "server-only";
import { getSettings } from "../db/settings";
import { trIn, type AdminLang } from "../i18n/admin";
import { sql } from "../db/pg";
import type { FieldError } from "../registry/types";
import type { BlockSpec } from "../declarative/spec";
import { getRecord, resolveRefs, type RecordRow } from "../declarative/records";
import { CHAT, EMAIL, isSendError, send, type Channel } from "./channels";
import { ACTION_SHORT, ActionError, cleanParams, RULE_ACTIONS, runAction, type ActionJob, type ActionParams, type RuleAction } from "../automation/actions";

// Правила: «когда в блоке случилось событие - сообщить в Telegram или на почту».
// Работают поверх шины событий и не мешают ей: правило ставит сообщение в очередь
// (notifications), отправка идёт отдельно, со своими повторами. Сбой Telegram или почты
// не ломает сохранение записи, а посетитель не ждёт отправки.

export type RuleEvent = "created" | "created_site" | "created_inbox" | "status_changed" | "updated" | "date" | "stage_age" | "paid" | "pay_claimed";
export const RULE_EVENTS: { key: RuleEvent; label: string }[] = [
  { key: "created_site", label: "новая запись с сайта (заявка из формы)" },
  { key: "created_inbox", label: "новая запись из почты или вебхука" },
  { key: "created", label: "любая новая запись" },
  { key: "status_changed", label: "смена статуса" },
  { key: "updated", label: "запись изменили" },
  { key: "date", label: "напоминание по дате в записи" },
  { key: "stage_age", label: "запись долго в одном статусе" },
  { key: "paid", label: "оплата получена" },
  { key: "pay_claimed", label: "клиент сообщил, что перевёл деньги" },
];
const REMINDERS: RuleEvent[] = ["date", "stage_age"];

export interface Rule {
  id: string;
  title: string;
  enabled: boolean;
  block_id: string;
  event: RuleEvent;
  stage: string | null;
  /** Что сделать: сообщить владельцу (notify) или действие (письмо клиенту, статус, поле, ИИ, вебхук) */
  action: RuleAction;
  params: ActionParams;
  /** telegram | email; у действий: email (письмо клиенту), webhook, action */
  channel: Channel | "webhook" | "action";
  target: string;
  template: string | null;
  /** date: поле с датой */
  field: string | null;
  /** date: сдвиг в днях (минус - до даты); stage_age: сколько дней в статусе */
  days: number | null;
  created_at: string;
}

/** Не больше стольких сообщений по одному правилу за час: защита от потока спама. */
export const PER_HOUR = 30;
const MAX_ATTEMPTS = 5;
const BACKOFF_MIN = [1, 5, 30, 120];

async function specs(): Promise<Map<string, BlockSpec>> {
  const rows = await sql()`select id, spec from blocks where kind = 'declarative' and spec is not null`;
  return new Map(rows.map((r) => [r.id as string, r.spec as BlockSpec]));
}

/** Проверить правило из админки или от проектировщика. */
export async function cleanRule(raw: unknown): Promise<{ ok: true; rule: Omit<Rule, "id" | "created_at"> } | { ok: false; errors: FieldError[] }> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const errors: FieldError[] = [];
  const spec = (await specs()).get(String(b.block_id ?? ""));
  if (!spec) errors.push({ field: "block_id", message: "Выберите блок" });
  const event = String(b.event ?? "") as RuleEvent;
  if (!RULE_EVENTS.some((e) => e.key === event)) errors.push({ field: "event", message: "Выберите, когда сообщать" });
  if (spec && event === "created_site" && !spec.form) errors.push({ field: "event", message: `У блока «${spec.title}» нет формы для посетителей` });
  if (spec && event === "status_changed" && !spec.statuses) errors.push({ field: "event", message: `У блока «${spec.title}» нет статусов` });
  if (spec && event === "stage_age" && !spec.statuses) errors.push({ field: "event", message: `У блока «${spec.title}» нет статусов` });
  const stage = typeof b.stage === "string" && b.stage ? b.stage : null;
  if (stage && (!["status_changed", "stage_age"].includes(event) || !spec?.statuses?.some((s) => s.key === stage))) errors.push({ field: "stage", message: "Такого статуса нет" });
  if (event === "stage_age" && !stage && spec?.statuses) errors.push({ field: "stage", message: "Выберите статус" });
  let field: string | null = null;
  let days: number | null = null;
  if (event === "date") {
    const dates = spec?.fields.filter((f) => f.type === "date") ?? [];
    if (spec && !dates.length) errors.push({ field: "event", message: `У блока «${spec.title}» нет поля с датой` });
    field = dates.find((f) => f.key === b.field)?.key ?? null;
    if (dates.length && !field) errors.push({ field: "field", message: "Выберите поле с датой" });
    days = Number(b.days ?? 0);
    if (!Number.isInteger(days) || days < -60 || days > 60) errors.push({ field: "days", message: "От -60 до 60 дней" });
  }
  if (event === "stage_age") {
    days = Number(b.days);
    if (!Number.isInteger(days) || days < 1 || days > 365) errors.push({ field: "days", message: "От 1 до 365 дней" });
  }
  const action = (String(b.action ?? "notify") || "notify") as RuleAction;
  if (!RULE_ACTIONS.some((a) => a.key === action)) errors.push({ field: "action", message: "Выберите, что сделать" });
  const { params, errors: pe } = action === "notify" ? { params: {}, errors: [] } : cleanParams(action, b.params, spec);
  errors.push(...pe);
  const channel = (action === "notify" ? String(b.channel ?? "") : action === "email_client" ? "email" : action === "webhook" ? "webhook" : "action") as Rule["channel"];
  if (action === "notify" && channel !== "telegram" && channel !== "email") errors.push({ field: "channel", message: "Выберите, куда сообщать" });
  let target = action === "notify" ? String(b.target ?? "").trim() : action === "email_client" ? (params.field ?? "") : action === "webhook" ? (params.url ?? "") : action;
  if (action === "notify" && channel === "telegram" && !CHAT.test(target)) errors.push({ field: "target", message: "Выберите чат Telegram" });
  if (action === "notify" && channel === "email") {
    const list = target.split(/[,;\s]+/).filter(Boolean);
    if (!list.length || list.length > 5 || !list.every((x) => EMAIL.test(x))) errors.push({ field: "target", message: "Укажите от 1 до 5 адресов e-mail через запятую" });
    target = list.join(", ");
  }
  const template = typeof b.template === "string" && b.template.trim() ? b.template.trim().slice(0, 2000) : null;
  // Не сразу, а через время после события (письмо «как вам ремонт?» через 3 дня после «Готово»). Минуты, до 90 дней.
  const delay = Math.max(0, Math.min(90 * 24 * 60, Math.trunc(Number((b.params as { delay?: unknown } | undefined)?.delay) || 0)));
  if (delay && event !== "date" && event !== "stage_age") (params as { delay?: number }).delay = delay;
  if (action === "email_client" && !template) errors.push({ field: "template", message: "Напишите текст письма" });
  const stageLabel = stage ? spec?.statuses?.find((s) => s.key === stage)?.label : null;
  const title =
    String(b.title ?? "").trim().slice(0, 100) ||
    (spec ? autoTitle(spec, event, stageLabel ?? null, field, days) + (action !== "notify" && ACTION_SHORT[action] ? ` → ${ACTION_SHORT[action]}` : "") : "Правило");
  if (errors.length) return { ok: false, errors };
  return { ok: true, rule: { title, enabled: b.enabled !== false, block_id: spec!.id, event, stage, action, params, channel, target, template, field, days } };
}

function autoTitle(spec: BlockSpec, event: RuleEvent, stageLabel: string | null, field: string | null, days: number | null): string {
  if (event === "date") {
    const label = spec.fields.find((f) => f.key === field)?.label ?? "дата";
    const when = !days ? "в день" : days < 0 ? `за ${-days} дн. до` : `через ${days} дн. после`;
    return `${spec.title}: напомнить ${when} «${label}»`;
  }
  if (event === "stage_age") return `${spec.title}: ${days} дн. в статусе «${stageLabel ?? ""}»`;
  return `${spec.title}: ${RULE_EVENTS.find((e) => e.key === event)?.label ?? ""}${stageLabel ? ` на «${stageLabel}»` : ""}`;
}

export async function listRules(): Promise<Rule[]> {
  return (await sql()`select * from rules order by created_at`) as unknown as Rule[];
}

export async function saveRule(raw: unknown): Promise<{ ok: true; id: string } | { ok: false; errors: FieldError[] }> {
  const c = await cleanRule(raw);
  if (!c.ok) return c;
  const r = c.rule;
  const id = (raw as { id?: unknown })?.id;
  // Такое же правило уже есть - второе слало бы те же сообщения дважды.
  const [dup] = await sql()`
    select id from rules where block_id = ${r.block_id} and event = ${r.event} and stage is not distinct from ${r.stage}
      and field is not distinct from ${r.field} and days is not distinct from ${r.days} and action = ${r.action} and params = ${sql().json(r.params as never)}
      and channel = ${r.channel} and target = ${r.target} and id::text is distinct from ${typeof id === "string" ? id : null}`;
  if (dup) return { ok: false, errors: [{ field: "_", message: "Такое правило уже есть" }] };
  if (typeof id === "string" && id) {
    const [u] = await sql()`
      update rules set title = ${r.title}, enabled = ${r.enabled}, block_id = ${r.block_id}, event = ${r.event}, stage = ${r.stage},
        action = ${r.action}, params = ${sql().json(r.params as never)}, channel = ${r.channel}, target = ${r.target}, template = ${r.template}, field = ${r.field}, days = ${r.days}
      where id::text = ${id} returning id`;
    if (!u) return { ok: false, errors: [{ field: "_", message: "Правило не найдено" }] };
    return { ok: true, id: u.id as string };
  }
  const [n] = await sql()`
    insert into rules (title, enabled, block_id, event, stage, action, params, channel, target, template, field, days)
    values (${r.title}, ${r.enabled}, ${r.block_id}, ${r.event}, ${r.stage}, ${r.action}, ${sql().json(r.params as never)}, ${r.channel}, ${r.target}, ${r.template}, ${r.field}, ${r.days}) returning id`;
  return { ok: true, id: n.id as string };
}

export async function deleteRule(id: string) {
  await sql()`delete from rules where id::text = ${id}`;
}

export async function setRuleEnabled(id: string, enabled: boolean) {
  await sql()`update rules set enabled = ${enabled} where id::text = ${id}`;
}

/** Последние сообщения - журнал в админке. */
export async function recentNotifications(limit = 30) {
  return sql()`
    select n.id, n.status, n.subject, n.channel, n.target, n.attempts, n.error, n.created_at, n.sent_at, n.next_at, r.title as rule
    from notifications n join rules r on r.id = n.rule_id order by n.id desc limit ${limit}`;
}

export async function retryNotification(id: number) {
  await sql()`update notifications set status = 'pending', next_at = now(), attempts = 0, error = null where id = ${id} and status in ('failed', 'skipped')`;
}

// ---------- текст сообщения ----------

function plain(v: unknown, f: BlockSpec["fields"][number], refs: Record<string, { title: string }>): string {
  if (v === null || v === undefined || v === "") return "";
  if (f.type === "checkbox") return v ? "да" : "нет";
  if (f.type === "image") return "";
  if (f.type === "file") return "📎";
  if (f.type === "ref") return refs[String(v)]?.title ?? "";
  if (f.type === "number") return `${Number(v).toLocaleString("ru-RU")}${f.suffix ? " " + f.suffix : ""}`;
  const s = String(v)
    .replace(/[#*_`>]+/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .trim();
  return s.length > 500 ? s.slice(0, 500) + "…" : s;
}

/** Сообщение по записи: шаблон с {ключ_поля} или все заполненные поля. Сообщение - владельцу, поэтому и скрытые поля тоже. */
export async function renderMessage(
  spec: BlockSpec,
  rec: RecordRow,
  rule: Pick<Rule, "event" | "template"> & Partial<Pick<Rule, "field" | "days" | "stage">>,
  payload: Record<string, unknown>
) {
  const refs = await resolveRefs(spec, [rec.data]);
  // Язык сообщений - тот, на котором владелец настраивал уведомления (сохраняется в notify_lang).
  const want = ((await getSettings().catch(() => ({}))) as { notify_lang?: string }).notify_lang;
  const lang: AdminLang = want === "en" || want === "pl" ? want : "ru";
  const t = (ru: string, vars?: Record<string, unknown>) => trIn(lang, ru, vars);
  const stageLabel = (k: unknown) => spec.statuses?.find((s) => s.key === k)?.label ?? "";
  const title = String(rec.data[spec.title_field] ?? "").trim() || t("без названия");
  const fmtDate = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split("-").reverse().join(".") : String(v ?? ""));
  const dateField = spec.fields.find((f) => f.key === rule.field);
  const money = typeof payload.amount === "number" ? `${(payload.amount / 100).toLocaleString(lang, { maximumFractionDigits: 2 })} ${String(payload.currency ?? "")}` : "";
  const how: Record<string, string> = { paypal: "PayPal", stripe: "Stripe", transfer: t("перевод"), manual: t("отмечено вручную") };
  const what =
    rule.event === "paid"
      ? t("оплачено {0}", { 0: money }) + (how[String(payload.method)] ? ` (${how[String(payload.method)]})` : "")
      : rule.event === "pay_claimed"
        ? t("клиент сообщил о переводе {0} - проверьте в банке", { 0: money })
        : rule.event === "date"
          ? t("напоминание: {0} {1}", { 0: (dateField?.label ?? t("дата")).toLowerCase(), 1: fmtDate(rec.data[rule.field ?? ""]) })
          : rule.event === "stage_age"
            ? t("{0} дн. в статусе «{1}»", { 0: rule.days, 1: stageLabel(rule.stage) })
            : rule.event === "status_changed"
              ? t("статус: {0}", { 0: [stageLabel(payload.from), stageLabel(payload.to)].filter(Boolean).join(" → ") })
              : rule.event === "updated"
                ? t("запись изменили")
                : payload.source === "site"
                  ? t("новая запись с сайта")
                  : t("новая запись");
  const icon = rule.event === "paid" ? "💰" : rule.event === "pay_claimed" ? "🏦" : REMINDERS.includes(rule.event) ? "⏰" : rule.event === "status_changed" ? "🔄" : rule.event === "updated" ? "✏️" : "🆕";
  const subject = `${spec.title}: ${what} - ${title}`.slice(0, 200);
  const values: Record<string, string> = { title, block: spec.title, event: what, status: stageLabel(rec.stage) };
  for (const f of spec.fields) values[f.key] = f.type === "date" ? fmtDate(rec.data[f.key]) : f.type === "checkbox" ? (rec.data[f.key] ? t("да") : t("нет")) : plain(rec.data[f.key], f, refs);
  let body: string;
  if (rule.template) body = rule.template.replace(/\{([a-z][a-z0-9_]*)\}/g, (_, k: string) => values[k] ?? "");
  else {
    const lines = spec.fields.filter((f) => f.key !== spec.title_field && values[f.key]).map((f) => `${f.label}: ${values[f.key]}`);
    if (spec.statuses && rule.event !== "status_changed" && values.status) lines.push(t("Статус: {0}", { 0: values.status }));
    body = [`${icon} ${spec.title} - ${what}`, title, ...(lines.length ? ["", ...lines] : [])].join("\n");
  }
  return { subject, body: body.slice(0, 3500) };
}

// ---------- обработка ----------

/** Что поставить в очередь по правилу: сообщение владельцу, письмо клиенту или задание-действие. */
async function queueItem(
  r: Rule,
  spec: BlockSpec,
  rec: RecordRow,
  payload: Record<string, unknown>
): Promise<{ channel: string; target: string; subject: string; body: string; skip?: string }> {
  const action = r.action ?? "notify";
  if (action === "notify") return { channel: r.channel, target: r.target, ...(await renderMessage(spec, rec, r, payload)) };
  if (action === "email_client") {
    const to = String(rec.data[r.params?.field ?? ""] ?? "").trim();
    const body = (await renderMessage(spec, rec, r, payload)).body;
    const subject = (await renderMessage(spec, rec, { ...r, template: r.params?.subject ?? "" }, payload)).body.slice(0, 200) || spec.title;
    return { channel: "email", target: to || "-", subject, body, ...(EMAIL.test(to) ? {} : { skip: "В записи нет e-mail клиента" }) };
  }
  const job: ActionJob = { action, block: spec.id, record: rec.id, rule: r.id, params: r.params ?? {} };
  if (action === "webhook") {
    const { subject } = await renderMessage(spec, rec, { ...r, template: null }, payload);
    job.payload = { event: r.event, block: spec.id, block_title: spec.title, record: { id: rec.id, data: rec.data, stage: rec.stage, status: rec.status, created_at: rec.created_at }, summary: subject };
  }
  return { channel: action === "webhook" ? "webhook" : "action", target: action === "webhook" ? (r.params?.url ?? "") : action, subject: r.title.slice(0, 200), body: JSON.stringify(job) };
}

/**
 * Просмотреть новые события и поставить сообщения в очередь. Курсор забирается
 * атомарно: два процесса не возьмут одни и те же события.
 */
export async function collect(): Promise<number> {
  const [c] = await sql()`select last_event from rules_cursor where id = 1`;
  if (!c) return 0;
  const from = Number(c.last_event);
  const events = await sql()`select id, type, payload, created_at from events where id > ${from} order by id limit 200`;
  if (!events.length) return 0;
  const to = Number(events[events.length - 1].id);
  const [claimed] = await sql()`update rules_cursor set last_event = ${to} where id = 1 and last_event = ${from} returning id`;
  if (!claimed) return 0;

  const rules = (await sql()`select * from rules where enabled and event not in ('date', 'stage_age')`) as unknown as Rule[];
  if (!rules.length) return 0;
  const all = await specs();
  let queued = 0;
  for (const ev of events) {
    const type = String(ev.type);
    const dot = type.lastIndexOf(".");
    const blockId = type.slice(0, dot);
    const kind = type.slice(dot + 1);
    const payload = (ev.payload ?? {}) as Record<string, unknown>;
    const matching = rules.filter(
      (r) =>
        r.block_id === blockId &&
        new Date(r.created_at) <= new Date(ev.created_at as string) &&
        (r.event === kind ||
          (r.event === "created_site" && kind === "created" && payload.source === "site") ||
          (r.event === "created_inbox" && kind === "created" && (payload.source === "mail" || payload.source === "webhook"))) &&
        (r.event !== "status_changed" || !r.stage || payload.to === r.stage) &&
        // Изменения, сделанные самим правилом, не запускают «запись изменили» и не запускают то же правило: без зацикливания.
        !(payload.by_rule && (r.event === "updated" || payload.by_rule === r.id))
    );
    if (!matching.length) continue;
    const spec = all.get(blockId);
    const rec = spec && typeof payload.id === "string" ? await getRecord(spec, payload.id) : null;
    if (!spec || !rec) continue;
    for (const r of matching) {
      const m = await queueItem(r, spec, rec, payload);
      const [{ n }] = await sql()`select count(*)::int as n from notifications where rule_id = ${r.id} and created_at > now() - interval '1 hour'`;
      const over = (n as number) >= PER_HOUR;
      const why = m.skip ?? (over ? `Больше ${PER_HOUR} сообщений за час по этому правилу - лишние пропущены (защита от спама)` : null);
      const res = await sql()`
        insert into notifications (rule_id, event_id, channel, target, subject, body, status, error, next_at)
        values (${r.id}, ${ev.id}, ${m.channel}, ${m.target}, ${m.subject}, ${m.body}, ${why ? "skipped" : "pending"}, ${why}, now() + ${`${r.params?.delay ?? 0} minutes`}::interval)
        on conflict (rule_id, event_id) do nothing returning id`;
      if (res.length && !why) queued++;
    }
  }
  return queued;
}

async function enqueue(r: Rule, key: string, m: { channel: string; target: string; subject: string; body: string; skip?: string }): Promise<boolean> {
  const [{ n }] = await sql()`select count(*)::int as n from notifications where rule_id = ${r.id} and created_at > now() - interval '1 hour'`;
  const over = (n as number) >= PER_HOUR;
  const why = m.skip ?? (over ? `Больше ${PER_HOUR} сообщений за час по этому правилу - лишние пропущены (защита от спама)` : null);
  const res = await sql()`
    insert into notifications (rule_id, key, channel, target, subject, body, status, error)
    values (${r.id}, ${key}, ${m.channel}, ${m.target}, ${m.subject}, ${m.body}, ${why ? "skipped" : "pending"}, ${why})
    on conflict (rule_id, key) where key is not null do nothing returning id`;
  return res.length > 0 && !why;
}

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const shiftDay = (day: string, n: number) => {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Напоминания по времени. По дате: в день «дата + сдвиг» после 8 утра (по часам сервера);
 * пропущенные за последние 3 дня тоже, более старые - нет. «Долго в статусе»: один раз
 * за каждое попадание записи в этот статус. Повторов нет: ключ «запись + дата».
 */
export async function remind(now = new Date()): Promise<number> {
  const rules = (await sql()`select * from rules where enabled and event in ('date', 'stage_age')`) as unknown as Rule[];
  if (!rules.length) return 0;
  const all = await specs();
  const today = localDay(now);
  let queued = 0;
  for (const r of rules) {
    const spec = all.get(r.block_id);
    if (!spec) continue;
    let rows: RecordRow[] = [];
    const keyOf: (rec: RecordRow & { stage_at?: string }) => string = (rec) =>
      r.event === "date" ? `date:${rec.id}:${rec.data[r.field!]}` : `age:${rec.id}:${new Date(rec.stage_at!).getTime()}`;
    if (r.event === "date" && r.field) {
      // Дата записи d срабатывает в день d + days. Значит, ищем d в [сегодня-3-days, сегодня-days].
      const last = now.getHours() >= 8 ? today : shiftDay(today, -1);
      const hi = shiftDay(last, -(r.days ?? 0));
      const lo = shiftDay(today, -3 - (r.days ?? 0));
      const created = shiftDay(localDay(new Date(r.created_at)), -(r.days ?? 0));
      const from = lo > created ? lo : created;
      rows = (await sql()`
        select id, data, slug, status, stage, sort, created_at, updated_at from block_records
        where block_id = ${spec.id} and data->>${r.field} >= ${from} and data->>${r.field} <= ${hi}
          and data->>${r.field} similar to '[0-9]{4}-[0-9]{2}-[0-9]{2}'`) as unknown as RecordRow[];
    } else if (r.event === "stage_age" && r.stage && r.days) {
      rows = (await sql()`
        select id, data, slug, status, stage, sort, created_at, updated_at, stage_at from block_records
        where block_id = ${spec.id} and stage = ${r.stage} and stage_at <= now() - ${`${r.days} days`}::interval`) as unknown as RecordRow[];
    }
    for (const rec of rows) {
      const key = keyOf(rec);
      const [exists] = await sql()`select 1 from notifications where rule_id = ${r.id} and key = ${key}`;
      if (exists) continue;
      if (await enqueue(r, key, await queueItem(r, spec, rec, {}))) queued++;
    }
  }
  return queued;
}

/** Отправить очередь. Строки захватываются одним запросом; упавший процесс отпустит их через 2 минуты. */
export async function deliver(): Promise<{ sent: number; failed: number }> {
  const rows = await sql()`
    update notifications set status = 'sending', attempts = attempts + 1, next_at = now() + interval '2 minutes'
    where id in (
      select id from notifications where status in ('pending', 'sending') and next_at <= now()
      order by id limit 20 for update skip locked)
    returning id, channel, target, subject, body, attempts`;
  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    try {
      if (r.channel === "action" || r.channel === "webhook") {
        const note = await runAction(JSON.parse(r.body as string) as ActionJob);
        await sql()`update notifications set status = 'sent', sent_at = now(), error = null, target = ${String(r.target).slice(0, 200)}, subject = ${`${r.subject}: ${note}`.slice(0, 200)} where id = ${r.id}`;
        sent++;
        continue;
      }
      await send({ channel: r.channel as Channel, target: r.target as string, subject: r.subject as string, body: r.body as string });
      await sql()`update notifications set status = 'sent', sent_at = now(), error = null where id = ${r.id}`;
      sent++;
    } catch (e) {
      failed++;
      const msg = isSendError(e) || e instanceof ActionError ? (e as Error).message : "Не удалось отправить";
      if (!isSendError(e) && !(e instanceof ActionError)) console.error("[notify]", e);
      const attempts = r.attempts as number;
      if (attempts >= MAX_ATTEMPTS) await sql()`update notifications set status = 'failed', error = ${msg} where id = ${r.id}`;
      else {
        const wait = BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)];
        await sql()`update notifications set status = 'pending', error = ${msg}, next_at = now() + ${`${wait} minutes`}::interval where id = ${r.id}`;
      }
    }
  }
  return { sent, failed };
}

const g = globalThis as unknown as { __notifyPass?: Promise<void> | null; __notifyAgain?: boolean };

/**
 * Проход правил: новые события -> очередь -> отправка. Если проход уже идёт - ещё один после него,
 * и возвращается тот же промис (такт планировщика его дожидается, а не запускает второй).
 */
export function rulesPass(): Promise<void> {
  if (g.__notifyPass) {
    g.__notifyAgain = true;
    return g.__notifyPass;
  }
  const p = (async () => {
    try {
      do {
        g.__notifyAgain = false;
        await collect();
        await deliver();
      } while (g.__notifyAgain);
    } catch (e) {
      console.error("[notify]", e);
    } finally {
      g.__notifyPass = null;
    }
  })();
  g.__notifyPass = p;
  return p;
}

/** Запустить проход в фоне сразу после события (не ждать). Повторы и напоминания - в такте планировщика. */
export function kick() {
  if (process.env.NOTIFY_AUTO === "0") return;
  void rulesPass();
}
