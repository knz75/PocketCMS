"use client";
import { __ } from "@/core/i18n/admin";
import { useState } from "react";
import type { Section } from "@/core/sections";
import { pagesAct } from "./ui/list";

type Msg = { role: "user" | "assistant"; content: string };
type Draft = { title: string; sections: Section[] };

/**
 * ИИ-помощник страницы: собирает и правит секции по просьбе. Ничего не сохраняет:
 * новые секции сразу видны в предпросмотре, человек жмёт «Сохранить» или «Вернуть как было».
 */
export default function PageAi({ draft, links, onDraft, onClose }: { draft: Draft; links: { href: string; title: string }[]; onDraft: (d: Draft) => void; onClose: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<Draft | null>(null);
  const empty = draft.sections.every((s) => s.sample);

  async function send() {
    const message = text.trim();
    if (busy || !message) return;
    setMsgs((m) => [...m, { role: "user", content: message }]);
    setText("");
    setBusy(true);
    try {
      const r = await pagesAct<{ reply: string; title: string | null; sections: Section[]; errors: { message: string }[] }>("ai", {
        message,
        draft,
        links,
        history: msgs,
      });
      const next = { title: draft.title.trim() ? draft.title : (r.title ?? draft.title), sections: r.sections };
      const changed = JSON.stringify(next) !== JSON.stringify({ title: draft.title, sections: draft.sections });
      const warn = r.errors.length ? "\n⚠ " + r.errors.map((e) => e.message).join("; ") : "";
      setMsgs((m) => [...m, { role: "assistant", content: r.reply + warn }]);
      if (changed) {
        setUndo({ title: draft.title, sections: draft.sections });
        onDraft(next);
      }
    } catch (e) {
      setMsgs((m) => [...m, { role: "assistant", content: "⚠ " + (e as Error).message }]);
    } finally {
      setBusy(false);
    }
  }

  const hints = empty
    ? [__("Страница о доставке: сроки, цены, вопросы и ответы"), __("О нас: история, три преимущества, отзывы, кнопка связи"), __("Тарифы: три карточки и вопросы об оплате")]
    : [__("Перепиши тексты короче и живее"), __("Добавь вопросы и ответы перед последней секцией"), __("Чередуй цвета секций, чтобы страница не была однотонной")];

  return (
    <div className="tai page-ai">
      <div className="tai-h">
        <b>{__("ИИ-помощник страницы")}</b>
        <small className="muted">{__("Собирает и правит секции этой страницы. Картинки и звук загружаете вы.")}</small>
        <button type="button" className="ico" title={__("Закрыть")} onClick={onClose}>
          ✕
        </button>
      </div>
      {!msgs.length && (
        <div className="tai-hints">
          {hints.map((h) => (
            <button key={h} type="button" className="chip" onClick={() => setText(h)}>
              {h}
            </button>
          ))}
        </div>
      )}
      <div className="tai-msgs">
        {msgs.map((m, i) => (
          <div key={i} className={`tai-msg ${m.role}`}>
            {m.content}
          </div>
        ))}
        {busy && <div className="tai-msg assistant muted">{__("Собираю страницу…")}</div>}
      </div>
      {undo && !busy && (
        <div className="tai-undo">
          {__("Изменения справа в предпросмотре. Нравится - нажмите «Сохранить».")}{" "}
          <button type="button" className="link" onClick={() => (onDraft(undo), setUndo(null))}>
            {__("Вернуть как было")}
          </button>
        </div>
      )}
      <div className="tai-in">
        <textarea
          rows={2}
          value={text}
          placeholder={empty ? __("Опишите страницу - соберу её из секций") : __("Например: добавь блок с ценами после баннера")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), send())}
        />
        <button type="button" className="btn primary" disabled={busy || !text.trim()} onClick={send}>
          {__("Отправить")}
        </button>
      </div>
    </div>
  );
}
