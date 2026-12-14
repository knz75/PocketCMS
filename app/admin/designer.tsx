"use client";
import { __ } from "@/core/i18n/admin";
import CapabilitiesNote from "./capabilities-note";
import { useState } from "react";
import type { BlockSpec } from "@/core/declarative/spec";
import type { Section } from "@/core/sections";
import { Mic, Preview } from "./builder";
import { AttachBar, useAttachments } from "@/core/ui/attach";

interface Plan {
  blocks: BlockSpec[];
  home: { title: string; sections: Section[] } | null;
  notify?: { block: string; event: "created_site" | "created" | "status_changed"; stage: string | null }[];
}
type Msg = { role: "user" | "assistant"; content: string };

const SEC_RU: Record<string, string> = { hero: "Баннер", text: "Текст", records: "Записи", form: "Форма", button: "Призыв с кнопкой" };

const EXAMPLES = [
  "У меня автосервис. Клиенты звонят, записываются на ремонт, я веду машины и долги. На сайте хочу услуги с ценами и запись онлайн.",
  "Маленькая мастерская мебели на заказ. Показываю готовые работы, принимаю заявки на замер, веду заказы по этапам: замер, проект, производство, установка.",
  "Репетитор английского: ученики, занятия, оплаты. На сайте - о себе, отзывы и запись на пробный урок.",
];

/**
 * Проектировщик: «расскажите, как вы работаете» -> система из нескольких связанных
 * блоков и главная страница. Ставится одной кнопкой; до этого ничего не меняется.
 */
export default function SystemDesigner({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [errors, setErrors] = useState<{ field: string; message: string }[]>([]);
  const [dropped, setDropped] = useState<string[]>([]);
  const [installedNames, setInstalledNames] = useState<{ id: string; title: string }[]>([]);
  const [withHome, setWithHome] = useState(true);
  const [busy, setBusy] = useState<"think" | "install" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const att = useAttachments();
  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const names = att.files.map((f) => "📎 " + (f.name || __("скриншот")));
    const message = [text.trim(), ...names].filter(Boolean).join("\n");
    if (!message || busy) return;
    const attachments = await att.payload();
    att.clear();
    const next: Msg[] = [...msgs, { role: "user", content: message }];
    setMsgs(next);
    setText("");
    setBusy("think");
    setErr(null);
    try {
      const res = await fetch("/api/system/design", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next, current: plan, attachments }),
      });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(r.error ?? __("Ошибка {0}", { 0: res.status }));
      const say = r.step === "ask" ? [r.say, ...(r.questions ?? []).map((q: string) => `• ${q}`)].filter(Boolean).join("\n") : r.say;
      setMsgs((m) => [...m, { role: "assistant", content: [...(r.attach_errors ?? []), say].join("\n") }]);
      if (r.step === "plan") {
        setPlan(r.plan);
        setErrors(r.errors ?? []);
        setDropped(r.dropped ?? []);
        setInstalledNames(r.installed ?? []);
        setOpen(null);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function install() {
    if (!plan) return;
    setBusy("install");
    setErr(null);
    try {
      const res = await fetch("/api/system/install", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...plan, with_home: withHome }),
      });
      const r = await res.json().catch(() => ({}));
      if (!res.ok || !r.ok) {
        if (r.errors) setErrors(r.errors);
        throw new Error(r.error ?? __("План не прошёл проверку"));
      }
      setDone(__("Готово: подключено блоков - {0}{1}{2}.{3}", { 0: r.installed.length, 1: r.home ? __(", главная собрана из секций") : "", 2: r.rules ? __(", уведомлений - {0}", { 0: r.rules }) : "", 3: r.notes?.length ? " " + (r.notes as string[]).map((n) => __(n)).join(" ") : "" }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const names = Object.fromEntries([...installedNames, ...(plan?.blocks ?? [])].map((b) => [b.id, b.title]));

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="window wide builder">
        <header className="win-head">
          <strong>{__("Создать систему с ИИ")}</strong>
          <span className="spacer" />
          <button className="btn sm" onClick={done ? onDone : onClose} disabled={!!busy}>
            ✕
          </button>
        </header>
        <div className="builder-body">
          <div className="builder-chat">
            <div className="builder-log">
              {!msgs.length && (
                <div className="muted builder-hint">
                  <p>
                    <b>{__("Расскажите, как сейчас у вас организована работа:")}</b>{" "}{__("чем занимаетесь, кто ваши клиенты, что вы записываете (в тетрадь, таблицу, телефон), что хотите показать на сайте. Можно голосом.")}
                  </p>
                  <p>{__("ИИ предложит систему - несколько связанных разделов и главную страницу. Вы посмотрите и поставите одной кнопкой.")}</p>
                  <CapabilitiesNote />
<p>{__("Например:")}</p>
                  {EXAMPLES.map((x) => (
                    <button key={x} className="example" onClick={() => setText(__(x))}>
                      {__(x)}
                    </button>
                  ))}
                </div>
              )}
              {msgs.map((m, i) => (
                <div key={i} className={`msg ${m.role === "user" ? "user" : "master"}`} style={{ whiteSpace: "pre-wrap" }}>
                  {m.content}
                </div>
              ))}
              {busy === "think" && <div className="msg master muted">{__("Продумываю систему…")}</div>}
            </div>
            {!done && (
              <form className="chat-in" onSubmit={send}>
                <textarea
                  rows={3}
                  value={text}
                  placeholder={plan ? __("Что поменять в плане?") : msgs.length ? __("Ваш ответ") : __("Как вы работаете?")}
                  onChange={(e) => setText(e.target.value)}
                  {...att.bind}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) send(e);
                  }}
                />
                <div className="builder-send">
                  <Mic onText={(t) => setText((x) => (x ? x.trimEnd() + " " : "") + t)} disabled={!!busy} />
                  <AttachBar a={att} disabled={!!busy} />
                  <button className="btn primary" disabled={!!busy || (!text.trim() && !att.files.length)}>
                    {plan ? __("Изменить план") : __("Отправить")}
                  </button>
                </div>
              </form>
            )}
          </div>
          <div className="builder-preview">
            {done ? (
              <div className="ok">
                <p>{done}</p>
                <p>{__("Разделы появились на схеме. Откройте любой, чтобы добавить записи - вручную или через ИИ-помощника.")}</p>
                <button className="btn primary" onClick={onDone}>
                  {__("К схеме")}
                </button>
              </div>
            ) : !plan ? (
              <p className="muted">{__("Здесь появится план: какие разделы будут, как они связаны, что увидят посетители сайта.")}</p>
            ) : (
              <div className="spec-preview">
                <h3>{__("Разделы (")}{plan.blocks.length})</h3>
                {plan.blocks.map((b) => (
                  <div key={b.id} className="plan-block">
                    <button className="plan-head" onClick={() => setOpen(open === b.id ? null : b.id)}>
                      <b>{__(b.title)}</b>
                      <span className="muted">
                        {" "}
                        · {b.fields.length}{" "}{__("полей")}
                        {b.fields.some((f) => f.type === "ref") ? __(" · связан с {0}", { 0: [...new Set(b.fields.filter((f) => f.ref).map((f) => `«${names[f.ref!] ?? f.ref}»`))].join(", ") }) : ""}
                        {b.statuses ? __(" · статусы: {0}", { 0: b.statuses.map((s) => s.label).join(" → ") }) : ""}
                        {b.site ? __(" · на сайте /{0}", { 0: b.site.path }) : __(" · только админка")}
                        {b.form ? __(" · форма для посетителей") : ""}
                      </span>
                      <span className="spacer" />
                      <span>{open === b.id ? "▲" : "▼"}</span>
                    </button>
                    {open === b.id && <Preview spec={b} names={names} />}
                  </div>
                ))}
                {!!plan.notify?.length && (
                  <>
                    <h3>{__("Уведомления")}</h3>
                    <ul className="spec-site">
                      {plan.notify.map((n, i) => {
                        const b = plan.blocks.find((x) => x.id === n.block);
                        const st = n.stage ? b?.statuses?.find((s) => s.key === n.stage)?.label : null;
                        return (
                          <li key={i}>
                            {n.event === "created_site" ? __("Новая заявка с сайта") : n.event === "created" ? __("Новая запись") : st ? __("Статус «{0}»", { 0: st }) : __("Смена статуса")}{" "}{__("в «")}{names[n.block] ?? n.block}{__("» - сообщение в Telegram или на почту")}
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
                {plan.home && (
                  <>
                    <h3>{__("Главная страница")}</h3>
                    <label className="check">
                      <input type="checkbox" checked={withHome} onChange={(e) => setWithHome(e.target.checked)} />{" "}{__("Собрать новую главную из секций (старая страница останется, просто перестанет быть главной)")}
                    </label>
                    {withHome && (
                      <ol className="spec-site">
                        {plan.home.sections.map((s, i) => (
                          <li key={i}>
                            <b>{__(SEC_RU[s.type] ?? s.type)}</b>
                            {s.title ? ` «${__(s.title)}»` : ""}
                            {s.block ? ` - ${names[s.block] ?? s.block}` : ""}
                            {s.button_label ? __(", кнопка «{0}» → {1}", { 0: s.button_label, 1: s.button_href }) : ""}
                          </li>
                        ))}
                      </ol>
                    )}
                  </>
                )}
              </div>
            )}
            {errors.length > 0 && !done && (
              <div className="err">
                {__("CMS не примет этот план:")}
                <ul>
                  {errors.map((e, i) => (
                    <li key={i}>{e.message}</li>
                  ))}
                </ul>
                {__("Напишите ИИ, чтобы поправил.")}
              </div>
            )}
            {dropped.length > 0 && !done && (
              <div className="hint-box">
                {__("Не взято из ответа ИИ:")}
                <ul>
                  {dropped.map((m, i) => (
                    <li key={i}>{__(m)}</li>
                  ))}
                </ul>
                {__("Остальное можно ставить. Если это нужно - напишите ИИ, чтобы поправил.")}
              </div>
            )}
            {err && <div className="err">{err}</div>}
            {plan && !done && (
              <div className="btns">
                <button className="btn primary" disabled={!!busy || errors.length > 0} onClick={install}>
                  {busy === "install" ? __("Устанавливаю…") : __("Установить всё")}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
