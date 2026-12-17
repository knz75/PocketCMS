"use client";
import { __ } from "@/core/i18n/admin";
import { useState } from "react";
import { action, money } from "./api";

interface Draft {
  name: string | null;
  price: number | null;
  currency: string;
  description: string | null;
  [k: string]: unknown;
}
interface Item {
  draft: Draft;
  errors: string[];
  on: boolean;
}

/**
 * Несколько товаров сразу: вставить прайс или таблицу - ИИ раскладывает по карточкам,
 * человек проверяет название и цену, снимает лишние галочки и добавляет.
 */
export default function BatchAdd({ blockId, onDone, onClose }: { blockId: string; onDone: () => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [items, setItems] = useState<Item[] | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function parse() {
    setBusy(true);
    setErr(null);
    try {
      const r = await action<{ reply: string; items: { draft: Draft; errors: string[] }[] }>(blockId, "batch_parse", { text });
      setReply(r.reply);
      setItems(r.items.map((x) => ({ ...x, on: !x.errors.length })));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!items) return;
    const picked = items.filter((x) => x.on);
    setBusy(true);
    setErr(null);
    try {
      const r = await action<{ created: number; failed: { index: number; errors: string[] }[] }>(blockId, "batch_save", { drafts: picked.map((x) => x.draft) });
      onDone();
      if (!r.failed.length) return onClose();
      // Остаются только не прошедшие проверку - с причинами.
      setItems(r.failed.map((f) => ({ draft: picked[f.index].draft, errors: f.errors, on: true })));
      setReply(__("Добавлено: {0}. Остальные не прошли проверку - исправьте и добавьте ещё раз.", { 0: r.created }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const edit = (i: number, k: "name" | "price", v: string) =>
    setItems((xs) => xs!.map((x, j) => (j === i ? { ...x, errors: [], draft: { ...x.draft, [k]: k === "price" ? (v === "" ? null : Number(v.replace(",", "."))) : v } } : x)));
  const count = items?.filter((x) => x.on).length ?? 0;

  return (
    <div className="tai batch">
      <div className="tai-h">
        <b>{__("Несколько товаров сразу")}</b>
        <small className="muted">{__("Вставьте прайс, список или таблицу из Excel - ИИ разложит по карточкам. Фото добавите потом в каждом товаре.")}</small>
        <button type="button" className="ico" title={__("Закрыть")} onClick={onClose}>
          ✕
        </button>
      </div>
      {!items ? (
        <>
          <textarea
            rows={8}
            value={text}
            placeholder={__("Например:\nВелосипед городской, 450, алюминий, 3 скорости\nШлем детский, 39, размеры S-M\n…")}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="btns">
            <span className="spacer" />
            <button type="button" className="btn primary" disabled={busy || !text.trim()} onClick={parse}>
              {busy ? __("Разбираю…") : __("Разобрать")}
            </button>
          </div>
        </>
      ) : (
        <>
          {reply && <div className="tai-msg assistant">{reply}</div>}
          <div className="batch-list">
            {items.map((x, i) => (
              <label key={i} className={`batch-row ${x.on ? "" : "off"}`}>
                <input type="checkbox" checked={x.on} onChange={(e) => setItems((xs) => xs!.map((y, j) => (j === i ? { ...y, on: e.target.checked } : y)))} />
                <span className="batch-fields">
                  <input className="batch-name" value={x.draft.name ?? ""} placeholder={__("Название")} onChange={(e) => edit(i, "name", e.target.value)} />
                  <span className="batch-sub">
                    <input className="batch-price" inputMode="decimal" value={x.draft.price ?? ""} placeholder={__("Цена")} onChange={(e) => edit(i, "price", e.target.value)} />
                    <small className="muted">{x.draft.price ? money(x.draft.price, x.draft.currency) : ""}</small>
                  </span>
                  {x.draft.description && <small className="muted batch-desc">{x.draft.description}</small>}
                  {x.errors.length > 0 && <em className="err small">{x.errors.join("; ")}</em>}
                </span>
              </label>
            ))}
          </div>
          {err && <div className="err small">{err}</div>}
          <div className="btns">
            <button type="button" className="btn" disabled={busy} onClick={() => setItems(null)}>
              {__("Назад к тексту")}
            </button>
            <span className="spacer" />
            <button type="button" className="btn primary" disabled={busy || !count} onClick={save}>
              {busy ? __("Добавляю…") : __("Добавить товары: {0}", { 0: count })}
            </button>
          </div>
        </>
      )}
      {!items && err && <div className="err small">{err}</div>}
    </div>
  );
}
