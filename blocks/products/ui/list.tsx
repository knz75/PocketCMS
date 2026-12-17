"use client";
import { __ } from "@/core/i18n/admin";
import { useEffect, useState } from "react";
import type { ListWindowProps } from "@/core/registry/types";
import { action, money } from "./lib/api";
import BatchAdd from "./lib/batch";

interface Row {
  id: string;
  name: string;
  price: number;
  currency: string;
  status: "draft" | "published" | "unpublished";
}

const STATUS: Record<Row["status"], string> = {
  draft: "черновик",
  published: "опубликован",
  unpublished: "снят",
};

export default function ProductList({ blockId, refreshKey, selectedId, onOpen, onNew, onChanged }: ListWindowProps) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [batch, setBatch] = useState(false);

  useEffect(() => {
    let alive = true;
    action<Row[]>(blockId, "list")
      .then((r) => alive && (setRows(r), setError(null)))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [blockId, refreshKey]);

  async function run(id: string, name: string, body: object) {
    setBusy(id);
    try {
      await action(blockId, name, body);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="pl">
      <div className="pl-head">
        <strong>{__("Товары")}</strong>
        <span className="btns">
          <button className={`btn ${batch ? "on" : ""}`} onClick={() => setBatch(!batch)}>
            {__("✦ Несколько сразу")}
          </button>
          <button className="btn" onClick={onNew}>
            {__("+ Новый товар")}
          </button>
        </span>
      </div>
      {batch && <BatchAdd blockId={blockId} onDone={onChanged} onClose={() => setBatch(false)} />}
      {error && <div className="err">{error}</div>}
      {!rows ? (
        <div className="muted">{__("Загрузка…")}</div>
      ) : rows.length === 0 ? (
        <div className="muted">{__("Товаров пока нет.")}</div>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>{__("Название")}</th>
              <th>{__("Цена")}</th>
              <th>{__("Статус")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.id === selectedId ? "sel" : ""} onClick={() => onOpen(r.id)}>
                <td>{r.name}</td>
                <td className="num">{money(r.price, r.currency)}</td>
                <td>
                  <span className={`badge st-${r.status}`}>{__(STATUS[r.status])}</span>
                </td>
                <td className="actions" onClick={(e) => e.stopPropagation()}>
                  <button className="btn sm" onClick={() => onOpen(r.id)}>
                    {__("Открыть")}
                  </button>
                  {r.status === "published" ? (
                    <button className="btn sm" disabled={busy === r.id} onClick={() => run(r.id, "set_status", { id: r.id, status: "unpublished" })}>
                      {__("Снять с публикации")}
                    </button>
                  ) : (
                    <button className="btn sm" disabled={busy === r.id} onClick={() => run(r.id, "set_status", { id: r.id, status: "published" })}>
                      {__("Опубликовать")}
                    </button>
                  )}
                  <button
                    className="btn sm danger"
                    disabled={busy === r.id}
                    onClick={() => {
                      if (confirm(__("Удалить «{0}»? Это действие нельзя отменить.", { 0: r.name }))) run(r.id, "delete", { id: r.id });
                    }}
                  >
                    {__("Удалить")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
