import "server-only";
import { cache } from "react";
import { getSettings } from "@/core/db/settings";
import { sectionDef } from "@/core/sections";
import { cleanContacts, contactDef, contactHref, type SiteContacts } from "./contacts";
import { localHref } from "./lang";

/**
 * Куда ведут кнопки сайта. Цели кнопок хранятся не готовыми адресами, а смыслом:
 *  - /stranica         - страница сайта (если её нет - кнопка на сайте не показывается);
 *  - #contacts, #form   - секция этой же страницы (первая секция такого вида);
 *  - contact:whatsapp   - контакт из «Контактов сайта» (не заполнен - кнопки нет);
 *  - https://…, tel:…, mailto:… - своя ссылка.
 * Контекст запроса (какие адреса есть, черновик оформления) кладёт renderSite.
 */
interface Ctx {
  exists: ((path: string) => Promise<boolean>) | null;
  themeDraft: string | null;
}

export const siteCtx = cache((): Ctx => ({ exists: null, themeDraft: null }));

/** Контакты сайта из «Настроек сайта». */
export const siteContacts = cache(async (): Promise<SiteContacts> => {
  const s = (await getSettings().catch(() => ({}))) as { contacts?: unknown };
  const c = cleanContacts(s.contacts).contacts;
  // Адрес и часы работы - на языке страницы (/en/...), если переведены.
  const { trSite } = await import("../translate");
  const tr = await trSite({ address: c.address ?? "", hours: c.hours ?? "" });
  return { ...c, address: tr.address || c.address, hours: tr.hours || c.hours };
});

const pathOk = cache(async (path: string): Promise<boolean> => {
  const ex = siteCtx().exists;
  if (!ex) return true;
  return ex(path).catch(() => false);
});

export type LinkState = { href: string; external: boolean } | { broken: string };

/**
 * Готовая ссылка для кнопки. anchors - виды секций на этой странице.
 * broken - почему кнопки нет (в редакторе кнопка подсвечивается, на сайте не показывается).
 */
export async function resolveLink(target: string | undefined, anchors: Set<string>): Promise<LinkState> {
  const t = (target ?? "").trim();
  if (!t) return { broken: "Не выбрано, куда ведёт кнопка" };
  if (t.startsWith("contact:")) {
    const kind = t.slice(8);
    const def = contactDef(kind);
    if (!def) return { broken: "Неизвестный контакт" };
    const href = contactHref(def.kind, (await siteContacts()).values[def.kind]);
    return href ? { href, external: /^https?:/.test(href) } : { broken: `${def.label} не заполнен в «Настройках сайта»` };
  }
  if (t.startsWith("#")) {
    if (t === "#top") return { href: "#top", external: false };
    return anchors.has(t.slice(1)) ? { href: t, external: false } : { broken: `На этой странице нет секции «${sectionDef(t.slice(1))?.label ?? t.slice(1)}»` };
  }
  if (t.startsWith("/")) {
    const path = t.split(/[?#]/)[0];
    return (await pathOk(path)) ? { href: localHref(t), external: false } : { broken: `Страницы ${path} нет на сайте` };
  }
  return { href: t, external: /^https?:/.test(t) };
}
