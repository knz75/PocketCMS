"use client";
import { __ } from "@/core/i18n/admin";
import { useState } from "react";
import AiForm from "../../_components/ai-form";

async function api(op: string, body?: unknown) {
  const res = await fetch(`/api/settings/ai/${op}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

export default function AiSettingsPage() {
  const [saved, setSaved] = useState(false);
  return (
    <main className="install">
      <h1>{__("Подключение ИИ")}</h1>
      <section className="panel">
        <AiForm api={api} onSaved={() => setSaved(true)} />
        {saved && <div className="note">{__("Сохранено. Блоки используют новое подключение со следующего запроса.")}</div>}
      </section>
    </main>
  );
}
