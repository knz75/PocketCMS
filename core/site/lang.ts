import "server-only";
import { cache } from "react";
import { getSettings } from "@/core/db/settings";
import { dirOf, siteStrings, type SiteStrings } from "./i18n";

export interface SiteLang {
  lang: string;
  dir: "ltr" | "rtl";
  /** Надписи сайта на языке сайта */
  t: SiteStrings;
  currency: string;
}

/** Язык, надписи и валюта сайта - один раз на запрос. */
export const siteLang = cache(async (): Promise<SiteLang> => {
  const s = await getSettings().catch(() => ({}) as Awaited<ReturnType<typeof getSettings>>);
  const lang = s.language ?? "ru";
  return { lang, dir: dirOf(lang), t: siteStrings(lang, s.site_strings?.[lang]), currency: s.currency ?? "PLN" };
});
