"use client";
import { __ } from "@/core/i18n/admin";
import { useEffect, useRef, useState } from "react";
import type { MasterWindowProps } from "@/core/registry/types";
import { call } from "./lib/api";

interface Reply {
  step: string;
  say: string;
  draft: unknown | null;
  fallback?: boolean;
  image_id?: string | null;
}
interface Msg {
  who: "user" | "master";
  text: string;
  tag?: string;
}

export default function ProductMaster({ blockId, itemId, sessionKey, appliedVersion, onDraft }: MasterWindowProps) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const url = `/api/blocks/${blockId}/master`;

  function show(r: Reply) {
    const tag = r.fallback ? __("ручной режим") : r.step === "redirect" ? __("вне блока") : undefined;
    setMsgs((m) => [...m, { who: "master", text: r.say, tag }]);
    if (r.draft && (r.step === "draft_review" || r.step === "clarify")) onDraft(r.image_id ? { ...(r.draft as object), _image_id: r.image_id } : r.draft);
  }

  // Новая сессия: при открытии окна, выборе товара в списке, "Новый товар".
  useEffect(() => {
    let alive = true;
    setMsgs([]);
    setBusy(true);
    call<{ session_id: string; reply: Reply }>(url, { event: "start", product_id: itemId })
      .then((r) => {
        if (!alive) return;
        setSessionId(r.session_id);
        setMsgs([{ who: "master", text: r.reply.say, tag: r.reply.fallback ? __("ручной режим") : undefined }]);
      })
      .catch((e) => alive && setMsgs([{ who: "master", text: e.message, tag: __("ошибка") }]))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey]);

  // Форма применена - мастер предлагает следующий товар.
  useEffect(() => {
    if (!appliedVersion || !sessionId) return;
    call<{ session_id: string; reply: Reply }>(url, { session_id: sessionId, event: "applied" }).then((r) => show(r.reply));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedVersion]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [msgs]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setText("");
    setMsgs((m) => [...m, { who: "user", text: message }]);
    setBusy(true);
    try {
      const r = await call<{ session_id: string; reply: Reply }>(url, { session_id: sessionId, message });
      setSessionId(r.session_id);
      show(r.reply);
    } catch (err) {
      setMsgs((m) => [...m, { who: "master", text: (err as Error).message, tag: __("ошибка") }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat">
      <div className="chat-head">
        <strong>{__("ИИ-мастер")}</strong>
        <span className="muted">{itemId ? __("редактирование") : __("создание")}</span>
      </div>
      <div className="chat-log">
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.who}`}>
            {m.tag && <span className="tag">{m.tag}</span>}
            {m.text}
          </div>
        ))}
        {busy && <div className="msg master muted">…</div>}
        <div ref={bottom} />
      </div>
      <form className="chat-in" onSubmit={send}>
        <textarea
          value={text}
          rows={3}
          placeholder={__("Текст о товаре или что поменять")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) send(e);
          }}
        />
        <button className="btn primary" disabled={busy || !text.trim()}>
          {__("Отправить")}
        </button>
      </form>
    </div>
  );
}
