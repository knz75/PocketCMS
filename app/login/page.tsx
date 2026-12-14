"use client";
import { __ } from "@/core/i18n/admin";
import { LangSwitch } from "@/core/i18n/provider";
import { useState } from "react";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <main className="install">
      <LangSwitch />
      <h1>{__("Вход")}</h1>
      <form
        className="panel"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          const res = await fetch("/api/auth/login", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email, password }),
          });
          if (res.ok) window.location.href = "/admin";
          else setError((await res.json()).error ?? __("Ошибка входа"));
        }}
      >
        <label className="field">
          <span>Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
        </label>
        <label className="field">
          <span>{__("Пароль")}</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <div className="err">{error}</div>}
        <button className="btn primary">{__("Войти")}</button>
      </form>
    </main>
  );
}
