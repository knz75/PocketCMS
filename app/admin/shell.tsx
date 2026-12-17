"use client";
import { __ } from "@/core/i18n/admin";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CanvasEdge, CanvasNode } from "@/core/canvas";
import Canvas from "./canvas";
import BlockBuilder from "./builder";
import SystemDesigner from "./designer";
import BlockWindow from "./block-window";

export interface CatalogItem {
  id: string;
  title: string;
  description: string;
  stub: boolean;
  requires: string[];
  /** Загруженный блок (описание без кода) - его можно удалить вместе с данными */
  declarative?: boolean;
  version?: string;
}

export default function AdminShell({
  projectName,
  nodes,
  edges,
  catalog,
  role,
  hasOwnBlocks,
  openId,
  view,
  addOpen,
}: {
  projectName: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  catalog: CatalogItem[];
  role: "admin" | "editor" | "viewer";
  hasOwnBlocks: boolean;
  openId: string | null;
  view: "home" | "schema";
  addOpen: boolean;
}) {
  const owner = role === "admin";
  const [open, setOpen] = useState<CanvasNode | null>(null);
  const [showCatalog, setShowCatalog] = useState(addOpen);
  const [showBuilder, setShowBuilder] = useState(false);
  const [showDesigner, setShowDesigner] = useState(false);
  const router = useRouter();
  useEffect(() => setShowCatalog(addOpen), [addOpen]);
  const closeCatalog = () => (setShowCatalog(false), addOpen && router.replace("/admin"));
  const node = openId ? nodes.find((n) => n.id === openId) : null;

  const modals = (
    <>
      {showCatalog && (
        <Catalog
          items={catalog}
          onClose={closeCatalog}
          onAdded={() => {
            closeCatalog();
            router.refresh();
          }}
          onChanged={() => router.refresh()}
          onBuild={() => (closeCatalog(), setShowBuilder(true))}
          onDesign={() => (closeCatalog(), setShowDesigner(true))}
        />
      )}
      {showDesigner && (
        <SystemDesigner
          onClose={() => setShowDesigner(false)}
          onDone={() => {
            setShowDesigner(false);
            router.refresh();
          }}
        />
      )}
      {showBuilder && (
        <BlockBuilder
          onClose={() => setShowBuilder(false)}
          onDone={() => {
            setShowBuilder(false);
            router.refresh();
          }}
        />
      )}
    </>
  );

  // Открыт раздел: его окно занимает всю правую часть.
  if (openId) {
    return (
      <div className="adm-page full">
        {node ? (
          <BlockWindow
            key={node.id}
            node={node}
            role={role}
            inline
            onClose={() => router.push("/admin")}
            onStatusChanged={() => router.refresh()}
          />
        ) : (
          <div className="adm-pad muted">{__("Раздел выключен или недоступен.")}</div>
        )}
        {modals}
      </div>
    );
  }

  if (view === "schema") {
    return (
      <div className="adm-page full admin">
        <div className="adm-head">
          <div className="adm-head-row">
            <h1>{__("Схема блоков")}</h1>
            {owner && (
              <button className="btn primary" onClick={() => setShowCatalog(true)}>
                {__("+ Добавить блок")}
              </button>
            )}
          </div>
          <p className="muted">
            {__("Те же блоки, что в меню слева, только нарисованные со связями: какой блок какие события передаёт другим. Нажмите на блок, чтобы открыть его.")}
          </p>
        </div>
        <Canvas nodes={nodes} edges={edges} onOpen={setOpen} />
        {open && (
          <BlockWindow
            node={open}
            role={role}
            onClose={() => setOpen(null)}
            onStatusChanged={() => {
              setOpen(null);
              router.refresh();
            }}
          />
        )}
        {modals}
      </div>
    );
  }

  const has = (id: string) => nodes.some((n) => n.id === id);
  const own = nodes.filter((n) => n.declarative);
  return (
    <div className="adm-page">
      <div className="adm-head">
        <h1>{projectName}</h1>
        <p className="muted">{__("Что будем делать сегодня?")}</p>
      </div>
      <div className="dash">
        {has("pages") && (
          <Link className="dash-card" href="/admin?b=pages">
            <i>▤</i>
            <b>{__("Страницы")}</b>
            <span>{__("Главная, О нас, Контакты: собирайте страницы из готовых секций и сразу смотрите результат.")}</span>
          </Link>
        )}
        {nodes.some((n) => n.id === "theme") && (
          <Link className="dash-card" href="/admin?b=theme">
            <i>◐</i>
            <b>{__("Оформление")}</b>
            <span>{__("Стиль сайта, цвета, шрифты, шапка. Можно попросить ИИ или показать скриншот понравившегося сайта.")}</span>
          </Link>
        )}
        {owner && nodes.some((n) => n.id === "theme") && (
          <Link className="dash-card" href="/admin/site">
            <i>☎</i>
            <b>{__("Настройки сайта")}</b>
            <span>{__("Название сайта, телефон, адрес, WhatsApp, Telegram, Messenger, соцсети - один раз, и они на всех страницах.")}</span>
          </Link>
        )}
        <a className="dash-card" href="/" target="_blank">
          <i>↗</i>
          <b>{__("Открыть сайт")}</b>
          <span>{__("Посмотреть сайт глазами посетителя.")}</span>
        </a>
        {own.map((n) => (
          <Link key={n.id} className="dash-card" href={`/admin?b=${n.id}`}>
            <i>▥</i>
            <b>{__(n.title)}</b>
            <span>{__("Записи раздела.")}</span>
          </Link>
        ))}
      </div>
      {owner && !hasOwnBlocks && (
        <div className="design-banner inline">
          <p>
            <b>{__("Нужны свои разделы?")}</b>{" "}{__("Расскажите ИИ, как вы работаете - он предложит разделы под ваше дело (клиенты, заказы, услуги, заявки с сайта) и соберёт главную страницу.")}
          </p>
          <button className="btn primary" onClick={() => setShowDesigner(true)}>
            {__("Создать систему с ИИ")}
          </button>
        </div>
      )}
      {!nodes.length && <p className="muted">{owner ? __("Подключите блоки в «Каталоге блоков».") : __("Вам пока не открыли ни одного раздела - попросите владельца сайта.")}</p>}
      {modals}
    </div>
  );
}

/** Каталог блоков: всё, что есть в CMS, но не подключено; здесь же загрузка своих блоков. */
function Catalog({
  items,
  onClose,
  onAdded,
  onChanged,
  onBuild,
  onDesign,
}: {
  items: CatalogItem[];
  onClose: () => void;
  onAdded: () => void;
  onChanged: () => void;
  onBuild: () => void;
  onDesign: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [errList, setErrList] = useState<{ field: string; message: string }[]>([]);
  const [ok, setOk] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const title = (id: string) => items.find((i) => i.id === id)?.title ?? id;

  const reset = () => (setErr(null), setErrList([]), setOk(null));

  async function add(id: string) {
    reset();
    setBusy(id);
    const res = await fetch(`/api/blocks/${id}/status`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "active" }),
    });
    setBusy(null);
    if (res.ok) onAdded();
    else setErr((await res.json().catch(() => ({}))).error ?? __("Не удалось подключить"));
  }

  async function upload(f: File) {
    reset();
    setBusy("upload");
    try {
      const res = await fetch("/api/blocks/upload", { method: "POST", headers: { "content-type": "application/json" }, body: await f.text() });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(r.errors ? __("Файл блока с ошибками - блок не установлен:") : (r.error ?? __("Не удалось загрузить")));
        setErrList(r.errors ?? []);
        return;
      }
      setOk(r.result === "updated" ? __("Блок «{0}» обновлён до версии {1}.", { 0: r.title, 1: r.version }) : __("Блок «{0}» загружен. Нажмите «Подключить», чтобы он появился на схеме.", { 0: r.title }));
      onChanged();
    } finally {
      setBusy(null);
      if (file.current) file.current.value = "";
    }
  }

  async function remove(b: CatalogItem) {
    if (!confirm(__("Удалить блок «{0}» и все его записи? Это нельзя отменить.", { 0: b.title }))) return;
    reset();
    setBusy(b.id);
    const res = await fetch(`/api/blocks/${b.id}/remove`, { method: "POST" });
    const r = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return setErr(r.error ?? __("Не удалось удалить"));
    setOk(__("Блок «{0}» удалён{1}.", { 0: b.title, 1: r.removed_records ? `, записей удалено: ${r.removed_records}` : "" }));
    onChanged();
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="window">
        <header className="win-head">
          <strong>{__("Добавить блок")}</strong>
          <span className="spacer" />
          <button className="btn sm" onClick={onClose}>
            ✕
          </button>
        </header>
        <div className="pad catalog">
          <div className="cat-upload cat-build cat-design">
            <div>
              <b>{__("Создать систему с ИИ")}</b>
              <p className="muted">{__("Расскажите, о чём сайт или как устроено ваше дело - ИИ предложит сразу несколько связанных разделов и главную страницу.")}</p>
            </div>
            <button className="btn primary sm" disabled={!!busy} onClick={onDesign}>
              {__("Рассказать")}
            </button>
          </div>
          <div className="cat-upload cat-build">
            <div>
              <b>{__("Свой раздел с ИИ")}</b>
              <p className="muted">{__("Опишите словами, что нужно: коллекция, каталог книг, расписание, клиенты, заказы - что угодно. ИИ составит раздел, CMS проверит, вы посмотрите и установите.")}</p>
            </div>
            <button className="btn primary sm" disabled={!!busy} onClick={onBuild}>
              {__("Описать словами")}
            </button>
          </div>
          {items.length > 0 && <div className="cat-sub">{__("Готовые блоки")}</div>}
          {!items.length && <p className="muted">{__("Все блоки уже на схеме. Новый раздел можно сделать с ИИ или загрузить файлом.")}</p>}
          {items.map((b) => (
            <div key={b.id} className={`cat-item ${b.stub ? "stub" : ""}`}>
              <div>
                <b>{__(b.title)}</b> {b.declarative && <span className="badge">{__("загружен ·")}{" "}{b.version}</span>}
                <p className="muted">{b.description ? __(b.description) : "—"}</p>
                {b.requires.filter((r) => items.some((i) => i.id === r)).length > 0 && (
                  <small className="muted">{__("Вместе с ним подключится:")}{" "}{b.requires.filter((r) => items.some((i) => i.id === r)).map((r) => __(title(r))).join(", ")}</small>
                )}
              </div>
              {b.stub ? (
                <span className="badge">{__("скоро")}</span>
              ) : (
                <div className="cat-btns">
                  <button className="btn primary sm" disabled={!!busy} onClick={() => add(b.id)}>
                    {busy === b.id ? "…" : __("Подключить")}
                  </button>
                  {b.declarative && (
                    <button className="btn sm danger" disabled={!!busy} onClick={() => remove(b)}>
                      {__("Удалить")}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          <div className="cat-upload">
            <div>
              <b>{__("Загрузить свой блок")}</b>
              <p className="muted">{__("Файл описания блока (block.json). В нём нет кода: CMS проверит описание и сама построит раздел в админке, страницы сайта и ИИ-мастер. Не понравится - выключите или удалите.")}</p>
            </div>
            <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <button className="btn sm" disabled={!!busy} onClick={() => file.current?.click()}>
              {busy === "upload" ? __("Проверяю…") : __("Выбрать файл")}
            </button>
          </div>
          {ok && <div className="ok">{ok}</div>}
          {err && (
            <div className="err">
              {err}
              {errList.length > 0 && (
                <ul>
                  {errList.map((e, i) => (
                    <li key={i}>
                      {e.field !== "_" && <code>{e.field}</code>} {e.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="muted small">{__("Отключить блок: откройте его на схеме и нажмите «Выключить». Данные блока при этом сохраняются.")}</p>
        </div>
      </div>
    </div>
  );
}
