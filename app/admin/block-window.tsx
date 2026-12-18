"use client";
import { __ } from "@/core/i18n/admin";
import { leaveOk } from "@/core/ui/unsaved";
import { Suspense, useState } from "react";
import type { CanvasNode } from "@/core/canvas";
import { clientModules } from "@/blocks/_generated/client";
import { DeclForm, DeclList, DeclMaster } from "@/core/declarative/admin";
import BlockBuilder from "./builder";
import History from "@/core/ui/history";

// Окно загруженного блока целиком строит ядро по описанию.
const DECL_MODS = { list: DeclList, form: DeclForm };
const DECL_MODS_AI = { ...DECL_MODS, master: DeclMaster };

/**
 * Окно блока. Оболочка знает только типы окон (manifest.ui), а компоненты
 * берёт из папки блока: ui/list.tsx, ui/form.tsx, ui/master.tsx.
 */
export default function BlockWindow({
  node,
  role = "admin",
  onClose,
  onStatusChanged,
  inline = false,
}: {
  inline?: boolean;
  node: CanvasNode;
  role?: "admin" | "editor" | "viewer";
  onClose: () => void;
  onStatusChanged: () => void;
}) {
  const owner = role === "admin";
  const readOnly = role === "viewer";
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);

  async function toggle() {
    setErr(null);
    const res = await fetch(`/api/blocks/${node.id}/status`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: node.status === "active" ? "inactive" : "active" }),
    });
    if (res.ok) onStatusChanged();
    else setErr((await res.json()).error);
  }

  const mods: Record<string, React.ComponentType<any>> = node.declarative ? (node.ui === "list_form_master" ? DECL_MODS_AI : DECL_MODS) : (clientModules[node.id] ?? {}); // eslint-disable-line @typescript-eslint/no-explicit-any
  // Типы окон: список+форма(+мастер ИИ) или окно настроек блока.
  const isOn = node.status === "active";
  const lfm = isOn && (node.ui === "list_form_master" || node.ui === "list_form") && mods.list && mods.form;
  const settings = isOn && node.ui === "settings" && mods.settings;
  const canWindow = !!(lfm || settings);
  const Settings = mods.settings;

  const win = (
      <div className={`window ${canWindow ? "wide" : ""} ${inline ? "inline" : ""} b-${node.id}`}>
        <header className="win-head">
          <strong>{__(node.title)}</strong>
          <span className={`badge st-${node.status}`}>{node.stub ? __("заглушка") : node.status === "active" ? __("включён") : __("выключен")}</span>
          <span className="spacer" />
          {readOnly && <span className="badge">{__("только просмотр")}</span>}
          {owner && node.declarative && (
            <button className="btn sm" onClick={() => setEdit(true)}>
              {__("Изменить блок с ИИ")}
            </button>
          )}
          {owner && node.declarative && <History kind="block" refId={node.id} label={__("Версии блока")} onRestored={() => window.location.reload()} />}
          {owner && !node.stub && (
            <button className="btn sm" onClick={toggle}>
              {node.status === "active" ? __("Выключить") : __("Включить")}
            </button>
          )}
          {!inline && (
            <button className="btn sm" onClick={onClose}>
              ✕
            </button>
          )}
        </header>
        {err && <div className="err">{err}</div>}
        {canWindow ? (
          <Suspense fallback={<div className="muted pad">{__("Загрузка…")}</div>}>
            {lfm ? (
              <ListFormMaster blockId={node.id} mods={mods} readOnly={readOnly} />
            ) : (
              <fieldset className="ro-wrap" disabled={readOnly}>
                <Settings blockId={node.id} />
              </fieldset>
            )}
          </Suspense>
        ) : (
          <div className="pad">
            {isOn && node.admin_page && (
              <p>
                <a className="btn primary" href={node.admin_page}>
                  {__("Открыть настройки «")}{__(node.title)}»
                </a>
              </p>
            )}
            <p className="muted">
              {isOn && node.admin_page
                ? __("Настройки блока - на отдельной странице.")
                : node.stub
                ? __("Блок-заглушка: появится в следующих версиях.")
                : node.status !== "active"
                  ? __("Блок выключен.")
                  : __("У блока нет окна в админке - он работает через события и слоты витрины.")}
            </p>
            <dl className="meta">
              <dt>{__("Публикует")}</dt>
              <dd>{node.publishes.join(", ") || "—"}</dd>
              <dt>{__("Подписан на")}</dt>
              <dd>{node.subscribes.join(", ") || "—"}</dd>
            </dl>
          </div>
        )}
      </div>
  );
  return (
    <>
    {inline ? win : (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {win}
    </div>
    )}
    {/* поверх окна блока */}
    {edit && <BlockBuilder editId={node.id} editTitle={node.title} onClose={() => setEdit(false)} onDone={() => (setEdit(false), onStatusChanged())} />}
    </>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ListFormMaster({ blockId, mods, readOnly }: { blockId: string; mods: Record<string, React.ComponentType<any>>; readOnly: boolean }) {
  const { list: List, form: Form } = mods;
  // Наблюдателю ИИ-мастер не нужен: он ничего не меняет.
  const Master = readOnly ? undefined : mods.master;
  const [itemId, setItemId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [sessionKey, setSessionKey] = useState(0);
  const [appliedVersion, setAppliedVersion] = useState(0);
  const [draft, setDraft] = useState<unknown>(null);
  const [draftVersion, setDraftVersion] = useState(0);

  // Справа пусто, пока человек сам не выбрал запись или «+ Новая» - иначе непонятно, что он редактирует.
  const [chosen, setChosen] = useState(false);
  const openItem = (id: string | null) => {
    if (!leaveOk()) return;
    setItemId(id);
    setChosen(true);
    setDraft(null);
    setSessionKey((k) => k + 1);
  };

  return (
    <div className={`lfm ${Master ? "" : "no-master"}`}>
      <div className="lfm-list">
        <List
          blockId={blockId}
          refreshKey={refreshKey}
          selectedId={itemId}
          onOpen={openItem}
          onNew={() => openItem(null)}
          onChanged={() => setRefreshKey((k) => k + 1)}
        />
      </div>
      <div className="lfm-form">
        {/* Только просмотр: все поля и кнопки формы неактивны (для любого блока). */}
        {chosen ? (
        <fieldset className="ro-wrap" disabled={readOnly}>
        <Form
          blockId={blockId}
          itemId={itemId}
          draft={draft}
          draftVersion={draftVersion}
          onNew={() => openItem(null)}
          onChanged={() => setRefreshKey((k) => k + 1)}
          onApplied={(id: string) => {
            setRefreshKey((k) => k + 1);
            setAppliedVersion((v) => v + 1);
            // С ИИ-мастером после сохранения форма готова к следующей записи; без него остаётся открытой сохранённая.
            if (Master) setItemId(null);
            else if (id) setItemId(id);
          }}
        />
        </fieldset>
        ) : (
          <div className="lfm-empty">
            <b>{__("Выберите запись слева")}</b>
            <span>{__("или создайте новую кнопкой над списком")}{Master ? __(" - либо попросите ИИ-помощника справа") : ""}.</span>
          </div>
        )}
      </div>
      {Master && (
      <div className="lfm-master">
        <Master
          blockId={blockId}
          itemId={itemId}
          sessionKey={sessionKey}
          appliedVersion={appliedVersion}
          onDraft={(d: unknown) => {
            setChosen(true);
            setDraft(d);
            setDraftVersion((v) => v + 1);
          }}
        />
      </div>
      )}
    </div>
  );
}
