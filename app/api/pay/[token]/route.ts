import { claimTransfer, getPayment, paymentsOn, paySettings, PayError, siteBase, stripeCheckout } from "@/core/payments";
import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { kick } from "@/core/notify/rules";
import { isInstalled } from "@/core/db/settings";
import { fail, json, readJson } from "../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __payHits?: Map<string, number[]> };
const hits: Map<string, number[]> = (g.__payHits ??= new Map());
function limited(key: string): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < 10 * 60_000);
  if (list.length >= 20) return true;
  list.push(now);
  hits.set(key, list);
  if (hits.size > 10_000) hits.clear();
  return false;
}

/** Действия клиента на странице оплаты: перейти в Stripe, сообщить о переводе. */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  if (!(await isInstalled())) return fail("Сайт ещё не установлен", 409);
  const { token } = await ctx.params;
  const p = await getPayment(token);
  if (!p) return fail("Платёж не найден", 404);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  if (limited(`${ip}|${token}`)) return fail("Слишком много попыток. Подождите несколько минут.", 429);
  if (p.status === "paid") return json({ ok: true, paid: true });
  if (p.status === "cancelled") return fail("Этот платёж отменён", 409);
  if (!(await paymentsOn())) return fail("Оплата на сайте сейчас выключена", 409);
  const b = await readJson(req);
  if (b.op === "stripe") {
    try {
      return json({ ok: true, url: await stripeCheckout(p, await siteBase(req.headers)) });
    } catch (e) {
      return fail(e instanceof PayError ? e.message : "Не удалось открыть оплату", 502);
    }
  }
  if (b.op === "claim") {
    if (!(await paySettings()).transfer) return fail("Перевод не настроен", 409);
    await claimTransfer(p);
    await dispatch(serverModules);
    kick();
    return json({ ok: true });
  }
  return fail("Неизвестная операция");
}
