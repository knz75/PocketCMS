import { handlePaypalIpn } from "@/core/payments";
import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { kick } from "@/core/notify/rules";
import { isInstalled } from "@/core/db/settings";
import { readText } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Уведомление PayPal об оплате (IPN). Ответ всегда 200 - иначе PayPal будет присылать
 * его снова; уведомлению не верим, пока сам PayPal его не подтвердит (handlePaypalIpn).
 */
export async function POST(req: Request) {
  if (!(await isInstalled())) return new Response("", { status: 200 });
  const raw = await readText(req, 64 * 1024).catch(() => null);
  if (raw === null) return new Response("", { status: 200 });
  const r = await handlePaypalIpn(raw).catch((e) => ({ ok: false, reason: (e as Error).message }));
  if (!r.ok) console.warn("[payments] PayPal IPN отклонён:", r.reason);
  else {
    await dispatch(serverModules);
    kick();
  }
  return new Response("", { status: 200 });
}
