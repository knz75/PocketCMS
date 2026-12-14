"use client";
import { __ } from "@/core/i18n/admin";
import { formatMinor } from "@/core/site/money";
import { useCallback, useEffect, useState } from "react";

interface Payment {
  id: string;
  token: string;
  title: string;
  amount: number;
  currency: string;
  status: "pending" | "claimed" | "paid" | "cancelled";
  method: string | null;
  created_at: string;
}
interface Info {
  enabled: boolean;
  can_write: boolean;
  currency: string;
  defaults: { amount: number | null; title: string };
  items: Payment[];
}

const STATUS: Record<string, [string, string]> = {
  pending: ["ждёт оплаты", "gray"],
  claimed: ["клиент сообщил о переводе", "yellow"],
  paid: ["оплачено", "green"],
  cancelled: ["отменён", "red"],
};
const money = (minor: number, cur: string) => formatMinor(minor, cur);

/** Оплата в окне записи: платежи по записи и кнопка «Ссылка на оплату». */
export default function PayBox({ blockId, recordId }: { blockId: string; recordId: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [title, setTitle] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      fetch(`/api/payments?block=${encodeURIComponent(blockId)}&record=${encodeURIComponent(recordId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then(setInfo)
        .catch(() => setInfo(null)),
    [blockId, recordId]
  );
  useEffect(() => {
    setOpen(false);
    setMsg(null);
    load();
  }, [load]);

  if (!info || (!info.enabled && !info.items.length)) return null;
  const canWrite = info.can_write;
  const post = async (body: unknown) => {
    setBusy(true);
    try {
      const res = await fetch("/api/payments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return (await res.json().catch(() => ({ ok: false, error: __("Ошибка {0}", { 0: res.status }) }))) as {
        ok: boolean;
        error?: string;
        errors?: { message: string }[];
        payment?: Payment;
      };
    } finally {
      setBusy(false);
    }
  };
  const copy = (token: string) => {
    const url = `${window.location.origin}/pay/${token}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    return url;
  };

  return (
    <div className="backlinks pay-box">
      <h4>{__("Оплата")}</h4>
      {info.items.map((p) => {
        const [label0, color] = STATUS[p.status] ?? [p.status, "gray"];
        const label = __(label0);
        return (
          <div key={p.id} className="pay-box-row">
            <span>
              <b>{money(p.amount, p.currency)}</b> <span className={`stage stage-${color}`}>{label}</span>
            </span>
            <span className="pay-box-btns">
              <button type="button" className="btn sm" onClick={() => setMsg({ ok: true, text: __("Ссылка скопирована: {0}", { 0: copy(p.token) }) })}>
                {__("Ссылка")}
              </button>
              {canWrite && (p.status === "pending" || p.status === "claimed") && (
                <button
                  type="button"
                  className="btn sm"
                  disabled={busy}
                  onClick={async () => {
                    if (!confirm(__("Отметить оплаченным? Проверьте, что деньги пришли."))) return;
                    const r = await post({ op: "status", id: p.id, status: "paid" });
                    if (!r.ok) setMsg({ ok: false, text: r.error ?? __("Ошибка") });
                    load();
                  }}
                >
                  {__("Оплачено")}
                </button>
              )}
            </span>
          </div>
        );
      })}
      {canWrite && info.enabled && !open && (
        <button
          type="button"
          className="btn sm"
          onClick={() => {
            setOpen(true);
            setTitle(info.defaults.title);
            setAmount(info.defaults.amount ? String(info.defaults.amount / 100).replace(".", ",") : "");
          }}
        >
          {__("Ссылка на оплату")}
        </button>
      )}
      {open && (
        <div className="pay-box-new">
          <label className="field">
            <span>{__("За что")}</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field">
            <span>{__("Сумма,")}{" "}{info.currency}</span>
            <input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} />
          </label>
          <div className="pay-box-btns">
            <button
              type="button"
              className="btn sm primary"
              disabled={busy || !amount}
              onClick={async () => {
                const r = await post({ op: "create", block: blockId, record: recordId, title, amount });
                if (!r.ok || !r.payment) return setMsg({ ok: false, text: r.error ?? r.errors?.map((e) => e.message).join("; ") ?? __("Ошибка") });
                setMsg({ ok: true, text: __("Ссылка скопирована - отправьте клиенту: {0}", { 0: copy(r.payment.token) }) });
                setOpen(false);
                load();
              }}
            >
              {__("Создать и скопировать")}
            </button>
            <button type="button" className="btn sm" onClick={() => setOpen(false)}>
              {__("Отмена")}
            </button>
          </div>
        </div>
      )}
      {msg && <p className={`small ${msg.ok ? "pay-msg-ok" : "err-text"}`}>{msg.text}</p>}
    </div>
  );
}
