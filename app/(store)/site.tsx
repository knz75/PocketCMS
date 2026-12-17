import { hrefIn, localHref, siteLang, splitLang } from "@/core/site/lang";
import { BUILTIN, dirOf, nativeName, siteStrings } from "@/core/site/i18n";
import { trSite } from "@/core/translate";
import { headers } from "next/headers";
import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSettings, isInstalled } from "@/core/db/settings";
import { listBlocks } from "@/core/registry";
import { lastEventId } from "@/core/bus";
import type { BlockRow, MenuItem, RouteMatch, ThemeLayoutProps } from "@/core/registry/types";
import { serverFor, uiFor } from "@/app/_blocks";
import LiveSlot from "./live";
import LangOffer, { type LangOfferItem } from "./lang-offer";
import { siteCtx } from "@/core/site/links";

/**
 * Сайт собирается из блоков:
 *  - страницу по адресу находит первый блок с manifest.routes, который её узнал (server.route);
 *  - меню собирается из server.menu всех активных блоков;
 *  - рамку (шапка, меню, подвал, стили) рисует активная тема (manifest.theme, ui/layout.tsx).
 * Ядро и приложение не знают, какие блоки есть: только контракты.
 */

export const active = cache(async (): Promise<BlockRow[]> => (await listBlocks()).filter((b) => b.status === "active"));

export const resolve = cache(async (key: string): Promise<{ block: BlockRow; match: RouteMatch } | null> => {
  const path = key ? key.split("/") : [];
  const routers = (await active()).filter((b) => typeof b.manifest.routes === "number").sort((a, b) => a.manifest.routes! - b.manifest.routes!);
  for (const block of routers) {
    try {
      const match = await (await serverFor(block))?.route?.(path);
      if (match) return { block, match };
    } catch (e) {
      console.error(`[site] блок ${block.id} не смог открыть /${key}:`, e);
    }
  }
  return null;
});

export async function buildMenu(blocks: BlockRow[]): Promise<MenuItem[]> {
  const lists = await Promise.all(blocks.map(async (b) => (await (await serverFor(b))?.menu?.().catch(() => [])) ?? []));
  return lists.flat().sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

const keyOf = (path: string[] | undefined) => (path ?? []).map((p) => decodeURIComponent(p)).join("/");

/** Название и описание сайта на языке страницы. */
async function siteTexts() {
  const [settings, L] = await Promise.all([getSettings(), siteLang()]);
  const tr = await trSite({ project_name: settings.project_name ?? "", tagline: settings.tagline ?? "" });
  return { name: tr.project_name || L.t.site, tagline: tr.tagline ?? "" };
}

export async function siteMetadata(pathIn: string[] | undefined): Promise<Metadata> {
  if (!(await isInstalled().catch(() => false))) return {};
  const path = await splitLang(pathIn);
  const key = keyOf(path);
  const [texts, found, L] = await Promise.all([siteTexts(), resolve(key), siteLang()]);
  const site = texts.name;
  const title = found ? found.match.title : site;
  // Та же страница на других языках - для поисковиков (hreflang). Адрес полный: так требует Google.
  let alternates: Metadata["alternates"];
  if (L.extra.length) {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const origin = host ? `${(h.get("x-forwarded-proto") ?? "http").split(",")[0]}://${host.split(",")[0]}` : "";
    const url = (code: string) => origin + hrefIn(code, L.main, key.split("/").map(encodeURIComponent).join("/"));
    alternates = { canonical: url(L.lang), languages: { ...Object.fromEntries([L.main, ...L.extra].map((c) => [c, url(c)])), "x-default": url(L.main) } };
  }
  return { title: title === site ? site : `${title} — ${site}`, ...(texts.tagline ? { description: texts.tagline } : {}), ...(alternates ? { alternates } : {}) };
}

/** override - готовое содержимое (страница оплаты) в рамке сайта, без поиска блока по адресу. */
export async function renderSite(pathIn: string[] | undefined, search: Record<string, string | string[] | undefined>, override?: React.ReactNode) {
  if (!(await isInstalled())) redirect("/install");
  // /en/... - страница на дополнительном языке: дальше всё (тексты, надписи, ссылки) на нём.
  const path = await splitLang(pathIn);
  const key = keyOf(path);
  // Для кнопок страниц: какие адреса есть на сайте и черновик оформления (контакты в предпросмотре).
  const ctx = siteCtx();
  ctx.exists = async (p) => p === "/" || !!(await resolve(p.split("/").filter(Boolean).map((x) => decodeURIComponent(x)).join("/")));
  ctx.themeDraft = typeof search.theme_draft === "string" ? search.theme_draft.slice(0, 40) : null;
  const [texts, blocks, found, afterId, L] = await Promise.all([siteTexts(), active(), override ? null : resolve(key), lastEventId(), siteLang()]);
  const siteName = texts.name;

  let content: React.ReactNode;
  if (override) {
    content = override;
  } else if (found) {
    const Page = await uiFor(found.block, found.match.component);
    content = Page ? await Page(found.match.props ?? {}) : null;
  } else if (key) {
    notFound();
  } else {
    content = (
      <div className="site-prose">
        <h1 className="site-h1">{L.t.empty_title}</h1>
        <p>{L.t.empty_text}</p>
      </div>
    );
  }

  // Ссылки меню - на языке страницы (/en/...).
  const menu = (await buildMenu(blocks)).map((m) => ({ ...m, href: localHref(m.href) }));
  const encoded = key.split("/").map(encodeURIComponent).join("/");
  const languages = L.extra.length
    ? [L.main, ...L.extra].map((code) => ({ code, name: nativeName(code), href: hrefIn(code, L.main, encoded), current: code === L.lang }))
    : undefined;
  // Плашка «есть версия на языке браузера»: текст каждого предложения - на его же языке.
  let offer: React.ReactNode = null;
  if (languages) {
    const custom = ((await getSettings().catch(() => ({}))) as { site_strings?: Record<string, Record<string, string>> }).site_strings ?? {};
    const offers: LangOfferItem[] = languages
      .filter((l) => !l.current)
      .map((l) => {
        const t = siteStrings(l.code, custom[l.code]);
        // Для языка без готового перевода фраза «есть на …» собирается с его названием - перевод с английского сказал бы «на английском».
        const text = BUILTIN[l.code] ? t.lang_offer : `${nativeName(l.code) || l.code.toUpperCase()} ›`;
        return { code: l.code, href: l.href, text, go: t.lang_go, close: t.close, dir: dirOf(l.code) };
      });
    offer = <LangOffer current={L.lang} offers={offers} />;
  }
  // Витрина обновляется сама, когда блоки публикуют события (товар добавили, страницу изменили...).
  const live = <LiveSlot types={[...new Set(blocks.flatMap((b) => b.manifest.publishes ?? []))]} afterId={afterId} />;

  const theme = blocks.find((b) => b.manifest.theme);
  const Layout = theme ? await uiFor(theme, "layout") : null;
  const preview = Object.fromEntries(
    Object.entries(search)
      .filter(([k, v]) => k.startsWith("theme_") && typeof v === "string")
      .map(([k, v]) => [k.slice(6), String(v).slice(0, 40)])
  );
  if (Layout) {
    const props: ThemeLayoutProps = {
      site: { name: siteName, language: L.lang, languages },
      menu,
      currentPath: localHref("/" + key),
      config: await themeConfig(theme!.config),
      preview,
      children: (
        <>
          {live}
          {content}
        </>
      ),
    };
    // Язык и направление письма сайта (для арабского, иврита - справа налево). display: contents - обёртка не влияет на вёрстку.
    return (
      <div lang={L.lang} dir={L.dir} className="site-root">
        {await Layout(props as unknown as Record<string, unknown>)}
        {offer}
      </div>
    );
  }

  // Тема не включена - простая рамка, чтобы сайт всё равно открывался.
  return (
    <main className="store" lang={L.lang} dir={L.dir}>
      {live}
      <header>
        <h1>{siteName}</h1>
        {languages && (
          <nav className="plain-menu">
            {languages.map((l) => (
              <a key={l.code} href={l.href} hrefLang={l.code} aria-current={l.current ? "page" : undefined}>
                {l.code.toUpperCase()}
              </a>
            ))}
          </nav>
        )}
        <nav className="plain-menu">
          {menu.map((m) => (
            <a key={m.href} href={m.href}>
              {m.title}
            </a>
          ))}
        </nav>
      </header>
      {content}
      {offer}
    </main>
  );
}

/** Объявление и подвал темы - на языке страницы. */
async function themeConfig(config: Record<string, unknown>): Promise<Record<string, unknown>> {
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const tr = await trSite({ announcement: str(config.announcement), footer: str(config.footer) });
  return tr.announcement === str(config.announcement) && tr.footer === str(config.footer) ? config : { ...config, announcement: tr.announcement, footer: tr.footer };
}
