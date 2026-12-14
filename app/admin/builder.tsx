"use client";
import { __ } from "@/core/i18n/admin";
import CapabilitiesNote from "./capabilities-note";
import { useEffect, useRef, useState } from "react";
import type { BlockSpec } from "@/core/declarative/spec";
import { AttachBar, useAttachments } from "@/core/ui/attach";

const TYPE_RU: Record<string, string> = {
  text: "строка",
  textarea: "текст",
  richtext: "текст с оформлением",
  number: "число",
  image: "картинка",
  file: "файл",
  select: "выбор из списка",
  checkbox: "да / нет",
  date: "дата",
  url: "ссылка",
  email: "e-mail",
  phone: "телефон",
  ref: "связь",
};

const EXAMPLES = [
  "Услуги: название, цена от, срок в днях, фото, описание. Каждая услуга - своя страница, в меню «Услуги».",
  "Команда: имя, должность, фото, пара слов о человеке. На сайте плиткой, по алфавиту.",
  "Вопросы и ответы для сайта, вручную по порядку.",
];

/**
 * Конструктор блоков: человек описывает блок словами, ИИ составляет описание,
 * ядро проверяет его. Установка - только кнопкой. editId - правка загруженного блока.
 */
export default function BlockBuilder({ editId, editTitle, onClose, onDone }: { editId?: string; editTitle?: string; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [log, setLog] = useState<{ who: "user" | "ai"; text: string }[]>([]);
  const [spec, setSpec] = useState<BlockSpec | null>(null);
  const [errors, setErrors] = useState<{ field: string; message: string }[]>([]);
  const [busy, setBusy] = useState<"build" | "install" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const att = useAttachments();
  async function build(e?: React.FormEvent) {
    e?.preventDefault();
    const names = att.files.map((f) => "📎 " + (f.name || __("скриншот")));
    const message = [text.trim(), ...names].filter(Boolean).join("\n");
    if (!message || busy) return;
    const attachments = await att.payload();
    att.clear();
    setBusy("build");
    setErr(null);
    setLog((l) => [...l, { who: "user", text: message }]);
    setText("");
    try {
      const res = await fetch("/api/blocks/build", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, draft: spec, edit_id: editId ?? null, attachments }),
      });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(r.error ?? __("Ошибка {0}", { 0: res.status }));
      setSpec(r.spec);
      setErrors(r.errors ?? []);
      setLog((l) => [...l, { who: "ai", text: r.say }]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function install() {
    if (!spec) return;
    setBusy("install");
    setErr(null);
    try {
      const up = await fetch("/api/blocks/upload", { method: "POST", body: JSON.stringify(spec) });
      const r = await up.json().catch(() => ({}));
      if (!up.ok) {
        setErrors(r.errors ?? []);
        throw new Error(r.error ?? __("Описание не прошло проверку"));
      }
      if (!editId) {
        const on = await fetch(`/api/blocks/${spec.id}/status`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "active" }) });
        if (!on.ok) throw new Error((await on.json().catch(() => ({}))).error ?? __("Блок загружен, но не подключился"));
      }
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function download() {
    if (!spec) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(spec, null, 2)], { type: "application/json" }));
    a.download = `${spec.id}.block.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="window wide builder">
        <header className="win-head">
          <strong>{editId ? __("Изменить блок «{0}» с ИИ", { 0: editTitle ?? editId }) : __("Создать блок с ИИ")}</strong>
          <span className="spacer" />
          <button className="btn sm" onClick={onClose} disabled={!!busy}>
            ✕
          </button>
        </header>
        <div className="builder-body">
          <div className="builder-chat">
            <div className="builder-log">
            {!log.length && (
              <div className="muted builder-hint">
                {editId ? (
                  <p>{__("Напишите, что поменять: добавить поле, убрать из меню, сделать список плиткой… Записи блока сохранятся.")}</p>
                ) : (
                  <>
                    <p>{__("Опишите словами, какой раздел нужен и что хранить в каждой записи. ИИ составит описание блока, CMS его проверит, а вы посмотрите и установите.")}</p>
                    <CapabilitiesNote />
<p>{__("Например:")}</p>
                    {EXAMPLES.map((x) => (
                      <button key={x} className="example" onClick={() => setText(__(x))}>
                        {__(x)}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
            {log.map((m, i) => (
              <div key={i} className={`msg ${m.who === "user" ? "user" : "master"}`}>
                {m.text}
              </div>
            ))}
            {busy === "build" && <div className="msg master muted">{__("Составляю блок…")}</div>}
            </div>
            <form className="chat-in" onSubmit={build}>
              <textarea
                rows={3}
                value={text}
                placeholder={spec || editId ? __("Что поменять?") : __("Какой блок нужен?")}
                onChange={(e) => setText(e.target.value)}
                {...att.bind}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) build(e);
                }}
              />
              <div className="builder-send">
                <Mic onText={(t) => setText((x) => (x ? x.trimEnd() + " " : "") + t)} disabled={!!busy} />
                  <AttachBar a={att} disabled={!!busy} />
                <button className="btn primary" disabled={!!busy || (!text.trim() && !att.files.length)}>
                  {spec || editId ? __("Изменить") : __("Сделать блок")}
                </button>
              </div>
            </form>
          </div>
          <div className="builder-preview">
            {!spec ? (
              <p className="muted">{__("Здесь появится, что получится: поля записи, страница на сайте, пункт меню.")}</p>
            ) : (
              <Preview spec={spec} />
            )}
            {errors.length > 0 && (
              <div className="err">
                {__("CMS не примет это описание:")}
                <ul>
                  {errors.map((e, i) => (
                    <li key={i}>
                      <code>{e.field}</code> {e.message}
                    </li>
                  ))}
                </ul>
                {__("Напишите ИИ, чтобы поправил, или опишите блок иначе.")}
              </div>
            )}
            {err && <div className="err">{err}</div>}
            {spec && (
              <div className="btns">
                <button className="btn primary" disabled={!!busy || errors.length > 0} onClick={install}>
                  {busy === "install" ? __("Устанавливаю…") : editId ? __("Сохранить изменения") : __("Установить и подключить")}
                </button>
                <button className="btn" onClick={download} disabled={!!busy}>
                  {__("Скачать block.json")}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Preview({ spec, names = {} }: { spec: BlockSpec; names?: Record<string, string> }) {
  const site = spec.site;
  return (
    <div className="spec-preview">
      <h3>
        {__(spec.title)} <span className="badge">{spec.version}</span>
      </h3>
      {spec.description && <p className="muted">{__(spec.description)}</p>}
      <h4>{__("Поля записи «")}{__(spec.item.name)}»</h4>
      <table>
        <tbody>
          {spec.fields.map((f) => (
            <tr key={f.key}>
              <td>
                <b>{__(f.label)}</b>
                {f.required && <span className="req"> *</span>}
                {f.key === spec.title_field && <small className="muted">{" "}{__("название")}</small>}
                {f.key === spec.image_field && <small className="muted">{" "}{__("главное фото")}</small>}
              </td>
              <td className="muted">
                {TYPE_RU[f.type] ? __(TYPE_RU[f.type]) : f.type}
                {f.ref ? __(" с «{0}»", { 0: f.ref === spec.id ? spec.title : (names[f.ref] ?? f.ref) }) : ""}
                {f.suffix ? `, ${f.suffix}` : ""}
                {f.options ? `: ${f.options.join(", ")}` : ""}
              </td>
              <td>
                {f.public === false && <span className="badge">{__("только в админке")}</span>}
                {f.warn_below !== undefined && <span className="badge">{__("«мало», если меньше")}{" "}{f.warn_below}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {spec.statuses && (
        <>
          <h4>{__("Статусы записи")}</h4>
          <p className="muted">
            {spec.statuses.map((x) => x.label).join(" → ")}
            {spec.status_public ? __(" (видны на сайте)") : __(" (только в админке)")}
          </p>
        </>
      )}
      {spec.totals && (
        <>
          <h4>{__("Итоги в карточке записи")}</h4>
          <ul className="spec-site">
            {spec.totals.map((t) => (
              <li key={t.key}>
                {__(t.label)}: {t.op === "sum" ? __("сумма") : __("количество")}{" "}{__("записей «")}{t.block === spec.id ? spec.title : (names[t.block] ?? t.block)}»
                {t.public ? __(" (видно на сайте)") : ""}
              </li>
            ))}
          </ul>
        </>
      )}
      {spec.form && (
        <>
          <h4>{__("Форма для посетителей")}</h4>
          <p className="muted">
            «{__(spec.form.title)}»: {spec.form.fields.map((k) => spec.fields.find((f) => f.key === k)?.label ?? k).join(", ")}
            {spec.form.path ? __("; своя страница /{0}", { 0: spec.form.path }) : __("; под списком на сайте")}
            {spec.form.consent ? __("; с галочкой согласия") : ""}{__(". Заявки приходят черновиками, со статусом «")}{spec.statuses?.[0]?.label ?? __("новая")}».
          </p>
        </>
      )}
      <h4>{__("На сайте")}</h4>
      {site ? (
        <ul className="spec-site">
          <li>
            {__("Раздел")}{" "}<code>/{site.path}</code> «{__(site.title)}»{site.menu ? __(", в меню «{0}»", { 0: site.menu }) : __(", без пункта меню")}
          </li>
          <li>
            {site.layout === "list" ? __("Список строками") : __("Карточки плиткой")}
            {site.card?.length ? __("; на карточке: {0}", { 0: site.card.map((k) => spec.fields.find((f) => f.key === k)?.label ?? k).join(", ") }) : ""}
          </li>
          <li>{site.detail ? __("У каждой записи своя страница /{0}/…", { 0: site.path }) : __("Отдельных страниц у записей нет")}</li>
        </ul>
      ) : (
        <p className="muted">{__("Не показывается - блок только для админки.")}</p>
      )}
      <h4>{__("ИИ-помощник для записей")}</h4>
      <p className="muted">{spec.ai ? spec.ai.instructions : __("Нет - записи заполняются вручную.")}</p>
    </div>
  );
}

/** Голосовой ввод через распознавание речи браузера (Chrome, Edge, Safari). Нет поддержки - кнопки нет. */
export function Mic({ onText, disabled }: { onText: (t: string) => void; disabled?: boolean }) {
  const [on, setOn] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<{ stop: () => void } | null>(null);
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    setSupported(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => ref.current?.stop();
  }, []);
  if (!supported) return null;

  function toggle() {
    if (on) return ref.current?.stop();
    const w = window as unknown as Record<string, new () => any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const rec = new (w.SpeechRecognition || w.webkitSpeechRecognition)();
    rec.lang = document.documentElement.lang || "ru-RU";
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => {
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onText(e.results[i][0].transcript.trim());
    };
    rec.onerror = (e: { error: string }) => setErr(e.error === "not-allowed" ? __("Нет доступа к микрофону - разрешите его в браузере") : __("Не удалось распознать речь"));
    rec.onend = () => setOn(false);
    ref.current = rec;
    setErr(null);
    rec.start();
    setOn(true);
  }
  return (
    <>
      <button type="button" className={`btn mic${on ? " on" : ""}`} onClick={toggle} disabled={disabled} title={on ? __("Остановить запись") : __("Сказать голосом")}>
        {on ? __("■ Стоп") : "🎤"}
      </button>
      {err && <span className="err-text">{err}</span>}
    </>
  );
}
