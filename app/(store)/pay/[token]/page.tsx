import { siteLang } from "@/core/site/lang";
import type { PayStrings } from "./pay-view";
import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { getSettings, isInstalled } from "@/core/db/settings";
import { fmtIban, fmtMoney, getPayment, methodsInfo, payCode, paypalUrl, siteBase, stripeSync } from "@/core/payments";
import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { kick } from "@/core/notify/rules";
import { renderSite } from "../../site";
import PayView from "./pay-view";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await siteLang();
  const name = (await getSettings().catch(() => ({ project_name: undefined }))).project_name ?? t.site;
  return { title: `${t.pay} — ${name}`, robots: { index: false, follow: false } };
}

/** Страница оплаты для клиента: сумма и способы, которые включил владелец. */
export default async function PayPage({ params, searchParams }: Props) {
  if (!(await isInstalled())) redirect("/install");
  const { token } = await params;
  const sp = await searchParams;
  let p = await getPayment(token);
  if (!p) notFound();
  // Клиент вернулся из Stripe (или открыл страницу снова) - спросить у Stripe, пришли ли деньги.
  const session = typeof sp.session_id === "string" ? sp.session_id : null;
  if (p.status !== "paid" && p.status !== "cancelled" && (session || p.stripe_session)) {
    if (await stripeSync(p, session)) {
      await dispatch(serverModules);
      kick();
      p = (await getPayment(token))!;
    }
  }
  const m = await methodsInfo();
  const { t, lang } = await siteLang();
  // Надписи страницы оплаты на языке сайта. BLIK бывает только в злотых.
  const keys = ["pay", "pay_code", "pay_paid", "pay_cancelled", "pay_claimed", "pay_paypal_wait", "pay_stripe_wait", "pay_test", "pay_opening", "pay_card", "pay_paypal", "pay_transfer", "pay_blik", "pay_to", "pay_account", "pay_bank", "pay_blik_phone", "pay_amount", "pay_ref", "pay_claim", "pay_off", "pay_none", "pay_retry", "copy", "copied", "form_sending"] as const;
  const strings = Object.fromEntries(keys.map((k) => [k, t[k]])) as PayStrings;
  if (p.currency === "PLN") strings.pay_card += " / BLIK";
  const base = await siteBase(await headers());
  const view = (
    <PayView
      token={p.token}
      title={p.title}
      amount={fmtMoney(p.amount, p.currency, lang)}
      t={strings}
      code={payCode(p.token)}
      status={p.status}
      back={sp.back === "paypal" ? "paypal" : session ? "stripe" : null}
      off={!m.active}
      paypal={m.active && m.paypal ? paypalUrl(p, m.paypal, base) : null}
      stripe={m.active && !!m.stripe}
      test={(m.stripe?.mode === "test" || !!m.paypal?.sandbox) ?? false}
      transfer={
        m.active && m.transfer
          ? { name: m.transfer.name, iban: m.transfer.iban ? fmtIban(m.transfer.iban) : null, bank: m.transfer.bank ?? null, blik: m.transfer.blik_phone ?? null, note: m.transfer.note ?? null }
          : null
      }
    />
  );
  return renderSite(["pay", token], sp, view);
}
