"use client";
import { useState } from "react";
import type { SiteStrings } from "@/core/site/i18n";

export type PayStrings = Pick<
  SiteStrings,
  | "pay" | "pay_code" | "pay_paid" | "pay_cancelled" | "pay_claimed" | "pay_paypal_wait" | "pay_stripe_wait" | "pay_test" | "pay_opening"
  | "pay_card" | "pay_paypal" | "pay_transfer" | "pay_blik" | "pay_to" | "pay_account" | "pay_bank" | "pay_blik_phone" | "pay_amount"
  | "pay_ref" | "pay_claim" | "pay_off" | "pay_none" | "pay_retry" | "copy" | "copied" | "form_sending"
>;

interface Props {
  /** Надписи на языке сайта */
  t: PayStrings;
  token: string;
  title: string;
  amount: string;
  code: string;
  status: "pending" | "claimed" | "paid" | "cancelled";
  back: "paypal" | "stripe" | null;
  paypal: string | null;
  stripe: boolean;
  test: boolean;
  off: boolean;
  transfer: { name: string; iban: string | null; bank: string | null; blik: string | null; note: string | null } | null;
}

function Copy({ text, t }: { text: string; t: PayStrings }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="pay-copy"
      onClick={() => navigator.clipboard?.writeText(text.replace(/\s/g, "")).then(() => (setDone(true), setTimeout(() => setDone(false), 1500)))}
    >
      {done ? t.copied : t.copy}
    </button>
  );
}

export default function PayView(p: Props) {
  const t = p.t;
  const [status, setStatus] = useState(p.status);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function act(op: "stripe" | "claim") {
    setBusy(op);
    setErr(null);
    try {
      const res = await fetch(`/api/pay/${p.token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op }) });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(r.error ?? t.pay_retry);
      if (r.paid) return setStatus("paid");
      if (op === "stripe" && typeof r.url === "string") return void (window.location.href = r.url);
      if (op === "claim") setStatus("claimed");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const open = status === "pending" || status === "claimed";
  return (
    <div className="pay-page">
      <h1 className="site-h1">{t.pay}</h1>
      <div className="pay-sum">
        <div className="pay-title">{p.title}</div>
        <div className="pay-amount">{p.amount}</div>
        <div className="pay-code">
          {t.pay_code}: {p.code}
        </div>
      </div>

      {status === "paid" && <p className="pay-ok">✅ {t.pay_paid}</p>}
      {status === "cancelled" && <p className="pay-err">{t.pay_cancelled}</p>}
      {status === "claimed" && <p className="pay-ok">{t.pay_claimed}</p>}
      {status === "pending" && p.back === "paypal" && <p className="pay-note">{t.pay_paypal_wait}</p>}
      {status === "pending" && p.back === "stripe" && <p className="pay-note">{t.pay_stripe_wait}</p>}
      {p.test && open && <p className="pay-note">{t.pay_test}</p>}

      {open && (
        <div className="pay-methods">
          {status === "pending" && p.stripe && (
            <button className="site-btn pay-btn" disabled={!!busy} onClick={() => act("stripe")}>
              {busy === "stripe" ? t.pay_opening : t.pay_card}
            </button>
          )}
          {status === "pending" && p.paypal && (
            <a className="site-btn pay-btn pay-paypal" href={p.paypal} rel="noopener">
              {t.pay_paypal}
            </a>
          )}
          {p.transfer && (
            <div className="pay-transfer">
              <h2>{p.transfer.iban ? t.pay_transfer : t.pay_blik}</h2>
              <dl>
                <dt>{t.pay_to}</dt>
                <dd>{p.transfer.name}</dd>
                {p.transfer.iban && (
                  <>
                    <dt>{t.pay_account}</dt>
                    <dd>
                      <span className="pay-mono">{p.transfer.iban}</span> <Copy t={t} text={p.transfer.iban} />
                    </dd>
                  </>
                )}
                {p.transfer.bank && (
                  <>
                    <dt>{t.pay_bank}</dt>
                    <dd>{p.transfer.bank}</dd>
                  </>
                )}
                {p.transfer.blik && (
                  <>
                    <dt>{t.pay_blik_phone}</dt>
                    <dd>
                      <span className="pay-mono">{p.transfer.blik}</span> <Copy t={t} text={p.transfer.blik} />
                    </dd>
                  </>
                )}
                <dt>{t.pay_amount}</dt>
                <dd>{p.amount}</dd>
                <dt>{t.pay_ref}</dt>
                <dd>
                  <span className="pay-mono">{p.code}</span> <Copy t={t} text={p.code} />
                </dd>
              </dl>
              {p.transfer.note && <p className="pay-note">{p.transfer.note}</p>}
              {status === "pending" && (
                <button className="site-btn pay-btn pay-secondary" disabled={!!busy} onClick={() => act("claim")}>
                  {busy === "claim" ? t.form_sending : t.pay_claim}
                </button>
              )}
            </div>
          )}
          {!p.stripe && !p.paypal && !p.transfer && (
            <p className="pay-err">{p.off ? t.pay_off : t.pay_none}</p>
          )}
        </div>
      )}
      {err && <p className="pay-err">{err}</p>}
    </div>
  );
}
