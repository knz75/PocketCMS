"use client";
import { useEffect } from "react";
import { ADMIN_LANGS, adminLang, setAdminLang, translateBody, type AdminLang } from "./admin";

let patched = false;

/**
 * Ставит язык админки до отрисовки детей (и на сервере, и в браузере). В нерусской админке
 * ответы /api/ переводятся на лету: ошибки ядра написаны по-русски, перевод - по словарю.
 */
export default function AdminLangProvider({ lang, children }: { lang: AdminLang; children: React.ReactNode }) {
  setAdminLang(lang);
  useEffect(() => {
    if (lang === "ru" || patched) return;
    patched = true;
    const orig = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const res = await orig(input, init);
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!/^(\/|https?:\/\/[^/]+\/)api\//.test(url) && !url.startsWith(location.origin + "/api/")) return res;
      if (!(res.headers.get("content-type") ?? "").includes("application/json")) return res;
      try {
        const body = translateBody(await res.clone().json());
        return new Response(JSON.stringify(body), { status: res.status, statusText: res.statusText, headers: res.headers });
      } catch {
        return res;
      }
    };
  }, [lang]);
  return <>{children}</>;
}

/** Переключатель RU / EN / PL: запоминается в браузере (cookie на год). */
export function setLangCookie(l: AdminLang) {
  document.cookie = `cms_lang=${l}; path=/; max-age=31536000; samesite=lax`;
  location.reload();
}

/** Язык админки: RU | EN | PL (в меню админки и в установщике). */
export function LangSwitch() {
  const cur = adminLang();
  return (
    <div className="lang-switch" aria-label="Language">
      {ADMIN_LANGS.map((l) => (
        <button key={l.id} type="button" className={l.id === cur ? "cur" : ""} title={l.title} onClick={() => l.id !== cur && setLangCookie(l.id)}>
          {l.id.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
