"use client";
import { __ } from "@/core/i18n/admin";
import { useEffect, useState } from "react";
import type { ListWindowProps } from "@/core/registry/types";

interface Row {
  id: string;
  title: string;
  slug: string;
  is_home: boolean;
  in_menu: boolean;
  status: string;
}

export async function pagesAct<T>(name: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/blocks/pages/action/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export default function PagesList({ refreshKey, selectedId, onOpen, onNew }: ListWindowProps) {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    pagesAct<Row[]>("list").then(setRows).catch(() => setRows([]));
  }, [refreshKey]);
  return (
    <div className="pad">
      <div className="list-h">
        <strong>{__("Страницы сайта")}</strong>
        <button className="btn primary sm" onClick={onNew}>
          {__("+ Новая страница")}
        </button>
      </div>
      {!rows ? (
        <p className="muted">{__("Загрузка…")}</p>
      ) : !rows.length ? (
        <p className="muted">{__("Страниц пока нет.")}</p>
      ) : (
        <ul className="items">
          {rows.map((r) => (
            <li key={r.id} className={r.id === selectedId ? "sel" : ""} onClick={() => onOpen(r.id)}>
              <b>
                <i className="pg-ico">{r.is_home ? "⌂" : "▤"}</i>
                {r.title}
              </b>
              <small className="muted">
                {r.is_home ? __("главная") : `/${r.slug}`}
                {r.status === "draft" ? __(" · черновик") : !r.in_menu ? __(" · не в меню") : ""}
              </small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
