"use client";
import { useEffect, useState } from "react";

export interface LangOfferItem {
  code: string;
  href: string;
  /** «Эта страница есть на русском» - на том языке, который предлагаем */
  text: string;
  go: string;
  close: string;
  dir: "ltr" | "rtl";
}

const KEY = "cms_lang_offer";
const base = (l: string) => l.toLowerCase().split("-")[0];

/**
 * Плашка «Эта страница есть на русском → Перейти». Сайт не перебрасывает посетителя сам
 * (так советует Google: робот и ссылки должны открывать то, что просили), а предлагает
 * язык браузера, если он есть на сайте и стоит у человека выше языка этой страницы.
 * Выбор или крестик запоминаются - плашка больше не появляется.
 */
export default function LangOffer({ current, offers }: { current: string; offers: LangOfferItem[] }) {
  const [offer, setOffer] = useState<LangOfferItem | null>(null);

  useEffect(() => {
    try {
      // В предпросмотре редактора (iframe админки) не мешаем.
      if (window.self !== window.top || localStorage.getItem(KEY)) return;
    } catch {
      return;
    }
    setOffer(pickOffer(navigator.languages?.length ? navigator.languages : [navigator.language], current, offers));
  }, [current, offers]);

  // Человек сам выбрал язык в переключателе - больше не предлагаем.
  useEffect(() => {
    const h = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[hreflang]");
      if (a) remember();
    };
    document.addEventListener("click", h);
    return () => document.removeEventListener("click", h);
  }, []);

  if (!offer) return null;
  return (
    <div className="lang-offer" lang={offer.code} dir={offer.dir} role="dialog" aria-label={offer.text}>
      <span>{offer.text}</span>
      <a href={offer.href} hrefLang={offer.code} onClick={remember}>
        {offer.go}
      </a>
      <button type="button" aria-label={offer.close} title={offer.close} onClick={() => (remember(), setOffer(null))}>
        ×
      </button>
    </div>
  );
}

/** Какой язык предложить: первый из языков браузера, который есть на сайте, - если он стоит выше языка этой страницы. */
export function pickOffer<T extends { code: string }>(browser: readonly string[], current: string, offers: T[]): T | null {
  for (const p of browser.map(base)) {
    if (p === base(current)) return null; // язык этой страницы человеку подходит
    const o = offers.find((x) => base(x.code) === p);
    if (o) return o;
  }
  return null;
}

function remember() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {}
}
