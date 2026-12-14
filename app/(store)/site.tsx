import { siteLang } from "@/core/site/lang";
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

export async function siteMetadata(path: string[] | undefined): Promise<Metadata> {
  if (!(await isInstalled().catch(() => false))) return {};
  const [settings, found] = await Promise.all([getSettings(), resolve(keyOf(path))]);
  const site = settings.project_name ?? (await siteLang()).t.site;
  const title = found ? found.match.title : site;
  return { title: title === site ? site : `${title} — ${site}`, ...(settings.tagline ? { description: settings.tagline } : {}) };
}

/** override - готовое содержимое (страница оплаты) в рамке сайта, без поиска блока по адресу. */
export async function renderSite(path: string[] | undefined, search: Record<string, string | string[] | undefined>, override?: React.ReactNode) {
  if (!(await isInstalled())) redirect("/install");
  const key = keyOf(path);
  // Для кнопок страниц: какие адреса есть на сайте и черновик оформления (контакты в предпросмотре).
  const ctx = siteCtx();
  ctx.exists = async (p) => p === "/" || !!(await resolve(p.split("/").filter(Boolean).map((x) => decodeURIComponent(x)).join("/")));
  ctx.themeDraft = typeof search.theme_draft === "string" ? search.theme_draft.slice(0, 40) : null;
  const [settings, blocks, found, afterId, L] = await Promise.all([getSettings(), active(), override ? null : resolve(key), lastEventId(), siteLang()]);
  const siteName = settings.project_name ?? L.t.site;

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

  const menu = await buildMenu(blocks);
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
      site: { name: siteName, language: L.lang },
      menu,
      currentPath: "/" + key,
      config: theme!.config,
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
      </div>
    );
  }

  // Тема не включена - простая рамка, чтобы сайт всё равно открывался.
  return (
    <main className="store" lang={L.lang} dir={L.dir}>
      {live}
      <header>
        <h1>{siteName}</h1>
        <nav className="plain-menu">
          {menu.map((m) => (
            <a key={m.href} href={m.href}>
              {m.title}
            </a>
          ))}
        </nav>
      </header>
      {content}
    </main>
  );
}
