import "server-only";
import { cache } from "react";
import { getSettings, type Settings } from "@/core/db/settings";
import { dirOf, isLanguage, siteStrings, type SiteStrings } from "./i18n";

export interface SiteLang {
  /** Язык этой страницы: основной или дополнительный (/en/...) */
  lang: string;
  dir: "ltr" | "rtl";
  /** Надписи сайта на языке страницы */
  t: SiteStrings;
  currency: string;
  /** Основной язык сайта - на нём тексты пишутся в админке */
  main: string;
  /** Дополнительные языки сайта */
  extra: string[];
}

/** Язык запроса: renderSite ставит его, если адрес начинается с кода дополнительного языка (/en/...). */
export const langCtx = cache((): { lang: string | null } => ({ lang: null }));

const settings = cache(async (): Promise<Settings> => getSettings().catch(() => ({}) as Settings));

/** Основной и дополнительные языки сайта. */
export function languagesOf(s: Settings): { main: string; extra: string[] } {
  const main = s.language ?? "ru";
  const extra = [...new Set((s.languages ?? []).filter((l) => isLanguage(l) && l !== main))];
  return { main, extra };
}

export async function siteLanguages(): Promise<{ main: string; extra: string[] }> {
  return languagesOf(await settings());
}

/** Язык, надписи и валюта страницы сайта. */
export async function siteLang(): Promise<SiteLang> {
  const s = await settings();
  const { main, extra } = languagesOf(s);
  const want = langCtx().lang;
  const lang = want && extra.includes(want) ? want : main;
  return { lang, dir: dirOf(lang), t: siteStrings(lang, s.site_strings?.[lang]), currency: s.currency ?? "PLN", main, extra };
}

/**
 * Первая часть адреса - код дополнительного языка? Тогда это язык страницы, а остаток - сам адрес.
 * /en/kontakty -> язык en, адрес kontakty. Адреса страниц одинаковые на всех языках.
 */
export async function splitLang(path: string[] | undefined): Promise<string[]> {
  const p = path ?? [];
  const { extra } = await siteLanguages();
  if (p[0] && extra.includes(p[0])) {
    langCtx().lang = p[0];
    return p.slice(1);
  }
  return p;
}

/** Системные адреса не зависят от языка. */
const SYSTEM = /^\/(files|media|api|pay|admin|login|install|_next)(\/|$|\?)/;

/** Внутренняя ссылка сайта на языке страницы: /kontakty -> /en/kontakty. */
export function localHref(href: string, lang: string | null = langCtx().lang): string {
  if (!lang || !href.startsWith("/") || href.startsWith("//") || SYSTEM.test(href)) return href;
  if (href === "/") return `/${lang}`;
  return /^\/[#?]/.test(href) ? `/${lang}${href.slice(1)}` : `/${lang}${href}`;
}

/** Тот же адрес на другом языке (для переключателя и hreflang). path - адрес без кода языка. */
export function hrefIn(lang: string, main: string, path: string): string {
  const p = path.replace(/^\/+/, "");
  if (lang === main) return "/" + p;
  return p ? `/${lang}/${p}` : `/${lang}`;
}
