import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { getBlock } from "@/core/registry";
import { specOf } from "@/core/declarative/server";
import { submitForm } from "@/core/declarative/records";
import { isInstalled } from "@/core/db/settings";
import { anyMethod, createPayment, paySettings } from "@/core/payments";
import { fail, json } from "../../_lib";
import { siteLang } from "@/core/site/lang";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 20 * 1024;
const WINDOW_MS = 10 * 60_000;
const PER_WINDOW = 5;
const MIN_FILL_MS = 2500;

// Не больше 5 заявок за 10 минут с одного адреса в один блок. В памяти процесса:
// для одного сервера достаточно, адреса нигде не сохраняются.
const g = globalThis as unknown as { __formHits?: Map<string, number[]> };
const hits: Map<string, number[]> = (g.__formHits ??= new Map());

function limited(key: string): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= PER_WINDOW) return true;
  list.push(now);
  hits.set(key, list);
  if (hits.size > 10_000) hits.clear();
  return false;
}

/** Форма на сайте: посетитель (без входа) создаёт запись блока - заявку, отзыв, запись на приём. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await isInstalled())) return fail("Сайт ещё не установлен", 409);
  const { id } = await ctx.params;
  const block = await getBlock(id);
  const spec = block && block.status === "active" ? specOf(block) : null;
  if (!spec?.form) return fail("Форма не найдена", 404);

  const text = await req.text();
  if (text.length > MAX_BODY) return fail("Слишком длинное сообщение", 413);
  let body: { data?: unknown; _consent?: unknown; _hp?: unknown; _t?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return fail("Неверный запрос");
  }
  // Бот: заполнил скрытое поле или отправил мгновенно. Отвечаем "успешно", чтобы не подсказывать.
  if (String(body._hp ?? "") !== "" || Number(body._t) < MIN_FILL_MS) return json({ ok: true });

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
  if (limited(`${ip}|${id}`)) return fail("Слишком много отправок. Попробуйте через несколько минут.", 429);

  const { t } = await siteLang();
  const msgs = { required: t.v_required, number: t.v_number, min: t.v_min, max: t.v_max, long: t.v_long, choose: t.v_choose, date: t.v_date, url: t.v_url, email: t.v_email, phone: t.v_phone, consent: t.v_consent };
  const res = await submitForm(spec, { ...((body.data as object) ?? {}), _consent: body._consent === true }, msgs);
  if (!res.ok) return json({ ok: false, errors: res.errors }, 422);
  // Предоплата после формы (настройка блока в «Оплате»): ссылка на страницу оплаты.
  let pay_url: string | undefined;
  const amount = (await paySettings()).blocks?.[spec.id]?.form_amount;
  if (amount && (await anyMethod())) {
    const name = String(((body.data as Record<string, unknown>) ?? {})[spec.title_field] ?? "").trim().slice(0, 60);
    const p = await createPayment({ title: `${spec.form.title}${name ? ": " + name : ""}`, amount, block_id: spec.id, record_id: res.id });
    if (p.ok) pay_url = `/pay/${p.payment.token}`;
  }
  await dispatch(serverModules);
  return json({ ok: true, ...(pay_url ? { pay_url } : {}) });
}
