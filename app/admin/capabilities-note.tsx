"use client";
import { __ } from "@/core/i18n/admin";
import { useState } from "react";

interface Caps {
  missing: { key: string; about: string }[];
  payments: { available: boolean };
}

/** «Что CMS умеет и чего пока нет» - тот же справочник ядра, что получает ИИ. Загружается, когда открыли. */
export default function CapabilitiesNote() {
  const [caps, setCaps] = useState<Caps | null>(null);
  const [err, setErr] = useState(false);
  return (
    <details
      className="caps-note"
      onToggle={(e) => {
        if (!(e.target as HTMLDetailsElement).open || caps) return;
        fetch("/api/system/capabilities")
          .then((r) => (r.ok ? r.json() : Promise.reject()))
          .then(setCaps)
          .catch(() => setErr(true));
      }}
    >
      <summary>{__("Чего CMS пока не умеет")}</summary>
      {err && <p className="err small">{__("Не удалось загрузить")}</p>}
      {caps && (
        <>
          <p className="small">{__("ИИ знает этот список: если попросить такое, он скажет честно и предложит ближайшее.")}</p>
          <ul className="small">
            {caps.missing.map((m) => (
              <li key={m.key}>{__(m.about)}</li>
            ))}
          </ul>
          <p className="small">
            {caps.payments.available
              ? __("Оплата включена: блоки можно подключить к ней в разделе «Оплата».")
              : __("Оплата есть отдельным блоком «Оплата» - сейчас он выключен, включается в «Каталоге блоков».")}
          </p>
        </>
      )}
    </details>
  );
}
