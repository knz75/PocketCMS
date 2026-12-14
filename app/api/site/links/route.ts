import { sql } from "@/core/db/pg";
import { getSettings } from "@/core/db/settings";
import { cleanContacts, filledContacts } from "@/core/site/contacts";
import { active, buildMenu } from "@/app/(store)/site";
import { guardStaff, json } from "../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Куда могут вести кнопки страниц (для выбора в редакторе): страницы сайта, адреса блоков
 * из меню (каталог, запись), заполненные контакты сайта.
 */
export async function GET() {
  const user = await guardStaff(false);
  if (user instanceof Response) return user;
  const [rows, menu, settings] = await Promise.all([
    sql()`select title, slug, is_home, status from pages order by is_home desc, sort, title`.catch(() => []),
    active().then(buildMenu).catch(() => []),
    getSettings(),
  ]);
  const pages = rows.map((r) => ({ href: r.is_home ? "/" : `/${r.slug}`, title: `${r.title as string}${r.status === "published" ? "" : " (черновик)"}` }));
  const seen = new Set(pages.map((p) => p.href));
  const other = menu.filter((m) => !seen.has(m.href)).map((m) => ({ href: m.href, title: m.title }));
  const contacts = filledContacts(cleanContacts(settings.contacts).contacts).map((f) => f.def.kind);
  return json({ pages: [...pages, ...other], contacts });
}
