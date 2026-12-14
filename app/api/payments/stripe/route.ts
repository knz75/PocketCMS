import { handleStripeWebhook } from "@/core/payments";
import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { kick } from "@/core/notify/rules";
import { isInstalled } from "@/core/db/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Вебхук Stripe (необязательно: оплату сайт и так проверяет, когда клиент возвращается). */
export async function POST(req: Request) {
  if (!(await isInstalled())) return new Response("not installed", { status: 503 });
  const raw = (await req.text()).slice(0, 200_000);
  const r = await handleStripeWebhook(raw, req.headers.get("stripe-signature") ?? "");
  if (!r.ok) return new Response(r.reason ?? "bad", { status: 400 });
  await dispatch(serverModules);
  kick();
  return new Response("ok", { status: 200 });
}
