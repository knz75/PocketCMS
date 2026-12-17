"use client";
import { sendForm } from "@/core/ui/upload";
import { useEffect, useState } from "react";
import type { SpecField, SpecForm } from "./spec";
import type { SiteStrings } from "@/core/site/i18n";

/**
 * Форма для посетителя сайта. Отправляет в /api/forms/<блок>; проверяет ядро.
 * Защита от ботов: скрытое поле-ловушка и время заполнения (бот отправляет мгновенно).
 */
export type FormStrings = Pick<SiteStrings, "form_send" | "form_sending" | "form_thanks" | "form_failed" | "form_offline" | "form_to_pay">;

export default function PublicForm({
  blockId,
  form,
  fields,
  hideTitle = false,
  t,
  options,
}: {
  blockId: string;
  form: SpecForm;
  fields: SpecField[];
  hideTitle?: boolean;
  /** Надписи на языке сайта */
  t: FormStrings;
  /** Подписи вариантов выбора на языке страницы: поле -> оригинал -> перевод (в заявку уходит оригинал) */
  options?: Record<string, Record<string, string>>;
}) {
  const [v, setV] = useState<Record<string, string | boolean>>({});
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [payUrl, setPayUrl] = useState<string | null>(null);
  const [shownAt, setShownAt] = useState(0);
  useEffect(() => setShownAt(Date.now()), []);
  // Файл уходит на сервер сразу при выборе; в заявку попадает его id.
  const [names, setNames] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState<string | null>(null);
  const [pct, setPct] = useState(0);
  async function attach(key: string, file: File) {
    setUploading(key);
    setPct(0);
    setErrors((e) => ({ ...e, [key]: "" }));
    try {
      const fd = new FormData();
      fd.append("file", file);
      const { ok, data: r } = await sendForm<{ id: string; name: string; error?: string }>(`/api/forms/${blockId}/files`, fd, (d) => setPct(Math.round(d * 100))).catch(() => {
        throw new Error(t.form_failed);
      });
      if (!ok) throw new Error(r.error ?? t.form_failed);
      setV((c) => ({ ...c, [key]: r.id }));
      setNames((n) => ({ ...n, [key]: r.name }));
    } catch (e) {
      setV((c) => ({ ...c, [key]: "" }));
      setNames((n) => ({ ...n, [key]: "" }));
      setErrors((x) => ({ ...x, [key]: (e as Error).message }));
    } finally {
      setUploading(null);
    }
  }

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("busy");
    const hp = (e.currentTarget.elements.namedItem("website") as HTMLInputElement | null)?.value ?? "";
    try {
      const res = await fetch(`/api/forms/${blockId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ data: v, _consent: consent, _hp: hp, _t: Date.now() - shownAt }),
      });
      const r = await res.json().catch(() => ({}));
      if (res.ok && r.ok) {
        if (typeof r.pay_url === "string" && r.pay_url.startsWith("/pay/")) setPayUrl(r.pay_url);
        return setState("done");
      }
      setErrors(Object.fromEntries((r.errors ?? [{ field: "_", message: r.error ?? t.form_failed }]).map((x: { field: string; message: string }) => [x.field, x.message])));
      setState("idle");
    } catch {
      setErrors({ _: t.form_offline });
      setState("idle");
    }
  }

  if (state === "done")
    return (
      <div className="site-form site-form-done">
        <h2>{form.title}</h2>
        <p>{form.success || t.form_thanks}</p>
        {payUrl && (
          <p>
            <a className="site-btn" href={payUrl}>
              {t.form_to_pay}
            </a>
          </p>
        )}
      </div>
    );

  return (
    <form className="site-form" onSubmit={send} noValidate>
      {!hideTitle && <h2>{form.title}</h2>}
      {/* ловушка для ботов: человек это поле не видит */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="site-hp" aria-hidden="true" />
      {fields.map((f) => {
        const val = v[f.key];
        const set = (x: string | boolean) => setV((c) => ({ ...c, [f.key]: x }));
        const err = errors[f.key];
        const label = f.label + (f.required ? " *" : "");
        if (f.type === "checkbox")
          return (
            <label key={f.key} className="site-check">
              <input type="checkbox" checked={!!val} onChange={(e) => set(e.target.checked)} /> {f.label}
            </label>
          );
        const str = typeof val === "string" ? val : "";
        let input: React.ReactNode;
        if (f.type === "file")
          input = (
            <span className="site-file">
              <input type="file" disabled={uploading === f.key} onChange={(e) => e.target.files?.[0] && attach(f.key, e.target.files[0])} />
              {uploading === f.key ? <small>⏳ {pct}%</small> : names[f.key] && <small>📎 {names[f.key]}</small>}
            </span>
          );
        else if (f.type === "textarea") input = <textarea rows={4} value={str} onChange={(e) => set(e.target.value)} />;
        else if (f.type === "select")
          input = (
            <select value={str} onChange={(e) => set(e.target.value)}>
              <option value="">—</option>
              {f.options!.map((o) => (
                <option key={o} value={o}>
                  {options?.[f.key]?.[o] ?? o}
                </option>
              ))}
            </select>
          );
        else
          input = (
            <input
              type={f.type === "email" ? "email" : f.type === "phone" ? "tel" : f.type === "date" ? "date" : f.type === "url" ? "url" : "text"}
              inputMode={f.type === "number" ? "decimal" : undefined}
              value={str}
              onChange={(e) => set(e.target.value)}
            />
          );
        return (
          <label key={f.key} className={`site-field ${err ? "has-err" : ""}`}>
            <span>
              {label}
              {f.suffix ? `, ${f.suffix}` : ""}
            </span>
            {input}
            {f.hint && <small>{f.hint}</small>}
            {err && <em>{err}</em>}
          </label>
        );
      })}
      {form.consent && (
        <label className={`site-check ${errors._consent ? "has-err" : ""}`}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> {form.consent}
          {errors._consent && <em>{errors._consent}</em>}
        </label>
      )}
      {errors._ && <p className="site-form-err">{errors._}</p>}
      <button className="site-btn" disabled={state === "busy" || !!uploading}>
        {state === "busy" ? t.form_sending : form.button || t.form_send}
      </button>
    </form>
  );
}
