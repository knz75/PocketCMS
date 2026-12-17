import type { Metadata } from "next";
import { __ } from "@/core/i18n/admin";
import { serverAdminLang } from "@/core/i18n/server";
import AdminLangProvider from "@/core/i18n/provider";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSettings, isInstalled } from "@/core/db/settings";
import { canUseBlock, currentStaff } from "@/core/auth";
import { listBlocks } from "@/core/registry";
import Sidebar, { type NavGroup } from "./sidebar";

export const dynamic = "force-dynamic";

/** Вкладка браузера: «Название сайта · Админка» на языке админки. */
export async function generateMetadata(): Promise<Metadata> {
  await serverAdminLang();
  const name = (await getSettings().catch(() => ({}) as { project_name?: string })).project_name;
  return { title: name ? `${name} · ${__("Админка")}` : __("Админка") };
}

/** Каркас админки: меню слева (как в обычных CMS), справа - открытый раздел. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!(await isInstalled())) redirect("/install");
  const lang = await serverAdminLang();
  const user = await currentStaff();
  if (!user) redirect("/login");
  const owner = user.role === "admin";
  const [blocks, settings] = await Promise.all([listBlocks(), getSettings()]);
  const on = blocks.filter((b) => b.status === "active" && canUseBlock(user, b.id, false));
  // Блок с окном в админке: список/форма или настройки.
  const withWindow = (b: (typeof on)[number]) => b.manifest.ui !== "none" && !b.manifest.stub;
  const item = (b: (typeof on)[number], title?: string) => ({ href: `/admin?b=${b.id}`, title: title ?? __(b.title), key: b.id });

  // Переводы - когда у сайта есть другие языки (Настройки сайта) и есть что править.
  const multi = (settings.languages ?? []).some((l) => l !== settings.language) && user.role !== "viewer";
  const site = [
    ...on.filter((b) => b.id === "pages").map((b) => item(b, __("Страницы"))),
    ...on.filter((b) => b.manifest.theme).map((b) => item(b, __("Оформление"))),
    ...(multi ? [{ href: "/admin/translate", title: __("Переводы"), key: "translate" }] : []),
    ...on.filter((b) => b.kind !== "declarative" && withWindow(b) && b.id !== "pages" && !b.manifest.theme).map((b) => item(b)),
  ];
  const own = on.filter((b) => b.kind === "declarative").map((b) => item(b));
  const groups: NavGroup[] = [
    { title: "", items: [{ href: "/admin", title: __("Главная"), key: "home" }] },
    { title: __("Сайт"), items: site },
    { title: __("Свои блоки"), items: own, add: owner ? { href: "/admin?add=1", title: __("+ Добавить блок") } : undefined },
  ];
  if (owner) {
    const payments = on.some((b) => b.id === "payments");
    groups.push({
      title: __("Работа"),
      items: [{ href: "/admin/notify", title: __("Правила"), key: "notify" }, { href: "/admin/sources", title: __("Подключения"), key: "sources" }, ...(payments ? [{ href: "/admin/payments", title: __("Оплата"), key: "payments" }] : [])],
    });
    groups.push({
      title: __("Настройки"),
      items: [
        { href: "/admin/site", title: __("Настройки сайта"), key: "site" },
        { href: "/admin?add=1", title: __("Каталог блоков"), key: "add" },
        { href: "/admin?view=schema", title: __("Схема блоков"), key: "schema" },
        { href: "/admin/ai", title: __("ИИ"), key: "ai" },
        { href: "/admin/users", title: __("Пользователи"), key: "users" },
        { href: "/admin/backup", title: __("Копии и сервер"), key: "backup" },
      ],
    });
  }

  return (
    <AdminLangProvider lang={lang}>
    <div className="adm" lang={lang} dir="ltr">
      <Suspense>
        <Sidebar
          site={settings.project_name ?? __("Сайт")}
          groups={groups.filter((g) => g.items.length || g.add)}
          email={user.email}
          role={user.role}
          canRename={owner}
        />
      </Suspense>
      <div className="adm-main">{children}</div>
    </div>
    </AdminLangProvider>
  );
}
