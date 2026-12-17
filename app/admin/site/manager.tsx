"use client";

import { __, adminLang } from "@/core/i18n/admin";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CONTACT_KINDS, checkContact, type ContactKind, type SiteContacts } from "@/core/site/contacts";
import { BUILTIN, dirOf, LANGUAGE_CODES, languageLabel, languageName, RU, SITE_KEYS, siteStrings, type SiteKey } from "@/core/site/i18n";
import { allCurrencies, currencyName, formatPrice } from "@/core/site/money";

const POPULAR_CUR = ["USD", "EUR", "GBP", "PLN", "UAH", "CZK", "CHF", "SEK", "NOK", "DKK", "TRY", "JPY", "CNY", "INR", "BRL", "CAD", "AUD", "KZT", "GEL", "RUB"];

interface Data {
  project_name: string;
  tagline: string;
  language: string;
  /** Другие языки сайта: /en/..., тексты - в «Переводах» */
  languages: string[];
  currency: string;
  site_strings: Record<string, Record<string, string>>;
  contacts: SiteContacts;
}

const GROUPS: { title: string; hint: string; kinds: ContactKind[] }[] = [
  { title: "Мессенджеры", hint: "Кнопки «Написать» на сайте ведут сюда. Заполните те, где вам удобно отвечать.", kinds: ["whatsapp", "telegram", "messenger", "viber", "signal", "line"] },
  { title: "Соцсети", hint: "Значки в подвале сайта и в секции «Контакты».", kinds: ["instagram", "facebook", "tiktok", "youtube", "linkedin", "x"] },
];

/**
 * Настройки сайта - как «Общие настройки» / «Данные магазина» в любой CMS:
 * название, описание, язык и контакты для клиентов. Внешний вид - отдельно, в «Оформлении».
 */
export default function SiteSettings() {
  const [d, setD] = useState<Data | null>(null);
  const [saved, setSaved] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [strLang, setStrLang] = useState("");
  const router = useRouter();

  useEffect(() => {
    fetch("/api/settings/site")
      .then((r) => r.json())
      .then((x: Data) => {
        setD(x);
        setSaved(JSON.stringify(x));
      });
  }, []);
  if (!d) return <main className="install">{__("Загрузка…")}</main>;

  const dirty = JSON.stringify(d) !== saved;
  const all = [d.language, ...d.languages.filter((l) => l !== d.language)];
  // Надписи какого языка правим: основного или другого языка сайта.
  const sl = all.includes(strLang) ? strLang : d.language;
  const hasBuiltin = !!BUILTIN[sl];
  const mine = d.site_strings[sl] ?? {};
  const shown = siteStrings(sl, mine);
  const setStr = (k: SiteKey, v: string) => setD({ ...d, site_strings: { ...d.site_strings, [sl]: { ...mine, [k]: v } } });
  const noStrings = all.filter((l) => !BUILTIN[l] && !d.site_strings[l]);
  async function translate(lang = sl) {
    if (!d) return;
    setAiBusy(true);
    setAiMsg(null);
    try {
      const r = await fetch("/api/settings/site/translate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: lang }) });
      const x = await r.json();
      if (!r.ok) throw new Error(x.error ?? __("Не получилось"));
      setD((cur) => (cur ? { ...cur, site_strings: { ...cur.site_strings, [lang]: x.strings } } : cur));
      setStrLang(lang);
      setAiMsg({ ok: true, text: __("Готово. Проверьте надписи ниже и нажмите «Сохранить».") });
    } catch (e) {
      setAiMsg({ ok: false, text: (e as Error).message });
    } finally {
      setAiBusy(false);
    }
  }
  const setC = (k: ContactKind, v: string) => setD({ ...d, contacts: { ...d.contacts, values: { ...d.contacts.values, [k]: v } } });
  const field = (k: ContactKind) => {
    const def = CONTACT_KINDS.find((x) => x.kind === k)!;
    const v = d.contacts.values[k] ?? "";
    const chk = v.trim() ? checkContact(k, v) : null;
    return (
      <label key={k} className="field ct-row">
        <span>
          <i className="ct-dot" style={{ background: def.color }} />
          {__(def.label)}
          {def.hint && <em> - {__(def.hint)}</em>}
        </span>
        <input value={v} placeholder={__(def.placeholder)} onChange={(e) => setC(k, e.target.value)} className={chk && "error" in chk ? "bad" : ""} />
        {chk && "error" in chk && <small className="err">{chk.error}</small>}
      </label>
    );
  };

  async function save() {
    if (!d) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/settings/site", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(d) });
      const x = await r.json();
      if (!r.ok) throw new Error(x.error ?? __("Не сохранилось"));
      const next = { ...d, contacts: x.contacts };
      setD(next);
      setSaved(JSON.stringify(next));
      setMsg({ ok: true, text: __("Сохранено - на сайте уже новые данные.") });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="install site-set">
      <h1>{__("Настройки сайта")}</h1>
      <p className="muted">{__("Основные данные сайта и как с вами связаться. Внешний вид (цвета, шрифты, логотип) - в «Оформлении».")}</p>

      <section className="set-card">
        <h2>{__("Основное")}</h2>
        <label className="field">
          <span>{__("Название сайта")}</span>
          <input value={d.project_name} maxLength={100} onChange={(e) => setD({ ...d, project_name: e.target.value })} />
          <small className="muted">{__("В шапке, подвале, заголовке вкладки браузера и в поиске.")}</small>
        </label>
        <label className="field">
          <span>{__("Короткое описание")}</span>
          <input value={d.tagline} maxLength={160} placeholder={__("Мебель из массива на заказ в Варшаве")} onChange={(e) => setD({ ...d, tagline: e.target.value })} />
          <small className="muted">{__("Одна строка о том, чем вы занимаетесь. Показывается в поиске Google под названием.")}</small>
        </label>
      </section>

      <section className="set-card">
        <h2>{__("Язык и валюта")}</h2>
        <div className="set-grid">
          <label className="field">
            <span>{__("Язык сайта")}</span>
            <select value={d.language} onChange={(e) => setD({ ...d, language: e.target.value })}>
              <optgroup label={__("Готовый перевод надписей")}>
                {LANGUAGE_CODES.filter((c) => BUILTIN[c]).map((c) => (
                  <option key={c} value={c}>
                    {languageLabel(c, adminLang())}
                  </option>
                ))}
              </optgroup>
              <optgroup label={__("Надписи переведёт ИИ или вы")}>
                {LANGUAGE_CODES.filter((c) => !BUILTIN[c])
                  .map((c) => ({ c, n: languageName(c, adminLang()) }))
                  .sort((a, b) => a.n.localeCompare(b.n, adminLang()))
                  .map(({ c, n }) => (
                    <option key={c} value={c}>
                      {languageLabel(c, adminLang())}
                    </option>
                  ))}
              </optgroup>
            </select>
            <small className="muted">
              {__("Основной язык: на нём вы пишете тексты в админке, на нём кнопки и сообщения сайта, формат дат и чисел.")}
              {dirOf(d.language) === "rtl" && __(" Сайт будет читаться справа налево.")}
            </small>
          </label>
          <label className="field">
            <span>{__("Валюта")}</span>
            <select value={d.currency} onChange={(e) => setD({ ...d, currency: e.target.value })}>
              <optgroup label={__("Частые")}>
                {POPULAR_CUR.filter((c) => allCurrencies().includes(c)).map((c) => (
                  <option key={c} value={c}>
                    {c} - {currencyName(c, adminLang())}
                  </option>
                ))}
              </optgroup>
              <optgroup label={__("Все валюты")}>
                {allCurrencies()
                  .filter((c) => !POPULAR_CUR.includes(c))
                  .map((c) => (
                    <option key={c} value={c}>
                      {c} - {currencyName(c, adminLang())}
                    </option>
                  ))}
              </optgroup>
            </select>
            <small className="muted">
              {__("Так цены выглядят на сайте:")}{" "}{formatPrice(1234.5, d.currency, d.language)}{__(". При смене валюты цены не пересчитываются - меняется только знак.")}
            </small>
          </label>
        </div>
        <div className="field">
          <span>{__("Другие языки сайта")}</span>
          <div className="lang-chips">
            {d.languages.map((l) => (
              <span key={l} className="chip lang-chip">
                {languageLabel(l, adminLang())}
                <button type="button" aria-label={__("Убрать")} title={__("Убрать")} onClick={() => setD({ ...d, languages: d.languages.filter((x) => x !== l) })}>
                  ×
                </button>
              </span>
            ))}
            {d.languages.length < 10 && (
              <select className="lang-add" value="" onChange={(e) => e.target.value && setD({ ...d, languages: [...d.languages, e.target.value] })}>
                <option value="">{__("+ Добавить язык")}</option>
                {LANGUAGE_CODES.filter((c) => c !== d.language && !d.languages.includes(c))
                  .map((c) => ({ c, n: languageName(c, adminLang()) }))
                  .sort((a, b) => a.n.localeCompare(b.n, adminLang()))
                  .map(({ c }) => (
                    <option key={c} value={c}>
                      {languageLabel(c, adminLang())}
                    </option>
                  ))}
              </select>
            )}
          </div>
          <small className="muted">
            {d.languages.length ? (
              <>
                {__("Адреса:")} {d.languages.map((l) => `/${l}/…`).join(", ")}. {__("Тексты переводятся в разделе")} <a href="/admin/translate">{__("«Переводы»")}</a>.
              </>
            ) : (
              __("Тот же сайт на других языках, с переключателем в шапке.")
            )}
          </small>
        </div>
        {noStrings.map((l) => (
          <div key={l} className="hint-box">
            {__("Для языка «")}{languageName(l, adminLang())}{__("» нет готового перевода надписей сайта - пока они на английском.")}{" "}
            <button type="button" className="btn primary sm" disabled={aiBusy} onClick={() => translate(l)}>
              {aiBusy ? __("Перевожу…") : __("Перевести с ИИ")}
            </button>
          </div>
        ))}
        {aiMsg && <div className={`msg small ${aiMsg.ok ? "ok" : "err"}`}>{aiMsg.text}</div>}
        <details className="set-strings">
          <summary>{__("Надписи на сайте (")}{languageName(sl, adminLang())})</summary>
          {all.length > 1 && (
            <div className="seg str-langs">
              {all.map((l) => (
                <button key={l} type="button" className={l === sl ? "on" : ""} onClick={() => setStrLang(l)}>
                  {languageName(l, adminLang())}
                </button>
              ))}
            </div>
          )}
          <p className="muted small">
            {__("Кнопки, сообщения форм, страница оплаты - всё, что сайт пишет сам. Можно поправить любую надпись под себя; пустое поле - вернуть стандартную.")}
            {hasBuiltin && (
              <>
                {" "}
                <button type="button" className="link" disabled={aiBusy} onClick={() => translate()}>
                  {aiBusy ? __("Перевожу…") : __("Перевести заново с ИИ")}
                </button>
              </>
            )}
          </p>
          <div className="str-list" dir={dirOf(sl)}>
            {SITE_KEYS.map((k) => (
              <label key={k} className="field str-row">
                <small dir="ltr">{RU[k]}</small>
                <input value={mine[k] ?? shown[k]} onChange={(e) => setStr(k, e.target.value)} />
              </label>
            ))}
          </div>
        </details>
      </section>

      <section className="set-card">
        <h2>{__("Контакты")}</h2>
        <p className="muted small">{__("Для ваших клиентов: появятся в подвале, в секции «Контакты» и в кнопках «Позвонить», «Написать». Пустые поля на сайте не показываются.")}</p>
        <div className="set-grid">
          {field("phone")}
          {field("email")}
          <label className="field">
            <span>{__("Адрес")}</span>
            <input value={d.contacts.address ?? ""} maxLength={300} placeholder={__("Варшава, ул. Примерная 1")} onChange={(e) => setD({ ...d, contacts: { ...d.contacts, address: e.target.value } })} />
          </label>
          <label className="field">
            <span>{__("Часы работы")}</span>
            <input value={d.contacts.hours ?? ""} maxLength={200} placeholder={__("Пн-Пт 9:00-18:00")} onChange={(e) => setD({ ...d, contacts: { ...d.contacts, hours: e.target.value } })} />
          </label>
        </div>
      </section>

      {GROUPS.map((g) => (
        <section key={g.title} className="set-card">
          <h2>{__(g.title)}</h2>
          <p className="muted small">{__(g.hint)}</p>
          <div className="set-grid">{g.kinds.map(field)}</div>
        </section>
      ))}

      <p className="muted small">
        {__("Кнопку «Позвонить» в шапке или круглую кнопку мессенджера в углу экрана можно включить в")}{" "}<a href={__("/admin?b=theme&open=Шапка и подвал")}>{__("Оформление → Шапка и подвал")}</a>{__(". Сообщения о новых заявках вам самим настраиваются в")}{" "}<a href="/admin/notify">{__("Уведомлениях")}</a>.
      </p>

      <div className="set-bar">
        {msg && <span className={msg.ok ? "ok-text" : "err-text"}>{msg.text}</span>}
        <button className="btn primary" disabled={!dirty || busy} onClick={save}>
          {busy ? __("Сохраняю…") : dirty ? __("Сохранить") : __("Сохранено")}
        </button>
      </div>
    </main>
  );
}
