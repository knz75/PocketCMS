import { sql } from "@/core/db/pg";
import { publish } from "@/core/bus";
import type { ApplyResult, BlockServer, FieldError } from "@/core/registry/types";
import { cleanSections, HREF, type Section } from "@/core/sections";
import { putPreview } from "@/core/preview";
import { loadTr } from "@/core/translate";
import { siteLang, siteLanguages } from "@/core/site/lang";
import { pageAi } from "@/core/sections/ai";

export type { Section };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TR: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n",
  о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "",
  э: "e", ю: "yu", я: "ya", є: "e", і: "i", ї: "i", ґ: "g", ą: "a", ć: "c", ę: "e", ł: "l", ń: "n", ó: "o", ś: "s", ź: "z", ż: "z",
};

/** Адрес страницы из названия: "О нас" -> "o-nas". */
export function slugify(s: string): string {
  return s
    .toLowerCase()
    .split("")
    .map((c) => TR[c] ?? c)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

const RESERVED = new Set(["admin", "admin-preview", "api", "install", "login", "media", "catalog", "_next"]);

interface PageDraft {
  id: string | null;
  title: string;
  slug: string;
  body: string;
  image_id: string | null;
  is_home: boolean;
  in_menu: boolean;
  sort: number;
  status: "draft" | "published";
  sections: unknown;
}

function normalize(raw: unknown): PageDraft {
  const b = (raw ?? {}) as Record<string, unknown>;
  const title = String(b.title ?? "").trim();
  return {
    id: typeof b.id === "string" && UUID.test(b.id) ? b.id : null,
    title,
    slug: slugify(String(b.slug ?? "").trim() || title),
    body: String(b.body ?? ""),
    image_id: typeof b.image_id === "string" && UUID.test(b.image_id) ? b.image_id : null,
    is_home: b.is_home === true,
    in_menu: b.in_menu !== false,
    sort: Number.isFinite(Number(b.sort)) ? Math.trunc(Number(b.sort)) : 100,
    status: b.status === "draft" ? "draft" : "published",
    sections: b.sections,
  };
}

async function apply(body: unknown): Promise<ApplyResult> {
  const d = normalize((body as { draft?: unknown })?.draft);
  const errors: FieldError[] = [];
  if (!d.title || d.title.length > 150) errors.push({ field: "title", message: "Название: 1-150 символов" });
  if (!d.slug) errors.push({ field: "slug", message: "Адрес: латинские буквы и цифры" });
  else if (RESERVED.has(d.slug)) errors.push({ field: "slug", message: "Этот адрес занят системой, выберите другой" });
  if (d.body.length > 100_000) errors.push({ field: "body", message: "Слишком длинный текст" });
  // Секции могут показывать записи и формы только загруженных блоков.
  const decl = await sql()`select id, spec ? 'form' as has_form from blocks where kind = 'declarative'`;
  const cs = cleanSections(d.sections, decl.map((b) => b.id as string), decl.filter((b) => b.has_form).map((b) => b.id as string));
  errors.push(...cs.errors);
  const sections = sql().json(cs.sections as never);
  if (!errors.length) {
    const [dup] = await sql()`select id from pages where slug = ${d.slug} and id is distinct from ${d.id}::uuid`;
    if (dup) errors.push({ field: "slug", message: "Страница с таким адресом уже есть" });
  }
  if (errors.length) return { ok: false, errors };

  if (d.id) {
    const [prev] = await sql()`select title, slug, body, image_id, is_home, in_menu, sort, status, sections from pages where id = ${d.id}`;
    if (prev) {
      const { remember, whoNow } = await import("@/core/revisions");
      await remember("page", d.id, prev, await whoNow(), { title: d.title, slug: d.slug, body: d.body, image_id: d.image_id, is_home: d.is_home, in_menu: d.in_menu, sort: d.sort, status: d.status, sections: cs.sections });
    }
  }
  const id = await sql().begin(async (tx) => {
    // Прежняя главная перестаёт быть главной и уходит из меню: её пункт вёл на «/», а теперь там другая страница.
    if (d.is_home) await tx`update pages set is_home = false, in_menu = false where is_home and id is distinct from ${d.id}::uuid`;
    if (d.id) {
      const r = await tx`
        update pages set title = ${d.title}, slug = ${d.slug}, body = ${d.body}, image_id = ${d.image_id},
          is_home = ${d.is_home}, in_menu = ${d.in_menu}, sort = ${d.sort}, status = ${d.status}, sections = ${sections}, updated_at = now()
        where id = ${d.id} returning id`;
      return (r[0]?.id as string) ?? null;
    }
    const [r] = await tx`
      insert into pages (title, slug, body, image_id, is_home, in_menu, sort, status, sections)
      values (${d.title}, ${d.slug}, ${d.body}, ${d.image_id}, ${d.is_home}, ${d.in_menu}, ${d.sort}, ${d.status}, ${sections})
      returning id`;
    return r.id as string;
  });
  if (!id) return { ok: false, errors: [{ field: "id", message: "Страница не найдена" }] };
  const type = d.id ? "page.updated" : "page.created";
  await publish(type, { id });
  return { ok: true, id, event: { type, payload: { id } } };
}

const server: BlockServer = {
  apply,
  actions: {
    async list() {
      return sql()`select id, title, slug, is_home, in_menu, status, sort from pages order by is_home desc, sort, title`;
    },
    async get(body: unknown) {
      const id = (body as { id?: string })?.id;
      if (!id || !UUID.test(id)) throw new Error("Неверный id");
      const [p] = await sql()`select id, title, slug, body, image_id, is_home, in_menu, sort, status, sections from pages where id = ${id}`;
      if (!p) throw new Error("Страница не найдена");
      return p;
    },
    /** Блоки для секций: какие можно показать записями и у каких есть форма. */
    async section_blocks() {
      const rows = await sql()`select id, title, status, spec ? 'form' as has_form from blocks where kind = 'declarative' order by title`;
      return rows.map((r) => ({ id: r.id, title: r.title, active: r.status === "active", form: !!r.has_form }));
    },
    /** Черновик страницы для живого предпросмотра в редакторе (в базу не пишется). */
    async preview(body: unknown) {
      const b = (body ?? {}) as { draft?: unknown; token?: string };
      const d = normalize(b.draft);
      const decl = await sql()`select id, spec ? 'form' as has_form from blocks where kind = 'declarative'`;
      const cs = cleanSections(d.sections, decl.map((x) => x.id as string), decl.filter((x) => x.has_form).map((x) => x.id as string));
      // Секции с ошибками (не выбран раздел, нет заголовка) в предпросмотре всё равно видны, насколько возможно.
      const data = { title: d.title || "Без названия", body: d.body, image_id: d.image_id, sections: cs.sections, slug: d.is_home ? "" : d.slug };
      return { token: putPreview("page", data, b.token) };
    },
    /** ИИ для страницы: просьба + текущие секции -> новые секции в редактор (в базу не пишется). */
    async ai(body: unknown) {
      const b = (body ?? {}) as { message?: unknown; draft?: unknown; history?: unknown; links?: unknown };
      const message = String(b.message ?? "").trim().slice(0, 4000);
      if (!message) throw new Error("Напишите, что сделать со страницей");
      const d = normalize(b.draft);
      const decl = await sql()`select id, title, spec ? 'form' as has_form from blocks where kind = 'declarative' and status = 'active' order by title`;
      const blocks = decl.map((x) => ({ id: x.id as string, title: x.title as string, form: !!x.has_form }));
      const current = cleanSections(d.sections, blocks.map((x) => x.id), blocks.filter((x) => x.form).map((x) => x.id)).sections;
      // Куда могут вести кнопки - тот же список, что редактор показывает в выборе ссылки.
      const pages = (Array.isArray(b.links) ? b.links : [])
        .slice(0, 60)
        .map((x) => ({ href: String((x as { href?: unknown })?.href ?? ""), title: String((x as { title?: unknown })?.title ?? "").slice(0, 100) }))
        .filter((x) => HREF.test(x.href));
      const history = (Array.isArray(b.history) ? b.history : [])
        .filter((x): x is { role: "user" | "assistant"; content: string } => !!x && (x.role === "user" || x.role === "assistant") && typeof x.content === "string")
        .map((x) => ({ role: x.role, content: x.content.slice(0, 1000) }));
      const r = await pageAi({ message, title: d.title, sections: current, history, language: (await siteLanguages()).main, blocks, pages });
      if (!r.ok)
        throw new Error(
          r.reason === "disabled"
            ? "ИИ не подключён: настройте его в разделе «ИИ» или собирайте страницу вручную"
            : r.reason === "quota"
              ? r.error
              : "ИИ не смог ответить, попробуйте ещё раз"
        );
      return { reply: r.reply, title: r.title, sections: r.sections, errors: r.errors };
    },
    async delete(body: unknown) {
      const id = (body as { id?: string })?.id;
      if (!id || !UUID.test(id)) throw new Error("Неверный id");
      await sql()`delete from pages where id = ${id}`;
      await publish("page.deleted", { id });
      return { ok: true };
    },
  },

  async route(path) {
    if (path.length > 1) return null;
    const rows = path.length
      ? await sql()`select id, title from pages where slug = ${path[0]} and status = 'published'`
      : await sql()`select id, title from pages where is_home and status = 'published'`;
    if (!rows[0]) return null;
    const title = (await titlesIn([rows[0].id as string]))[rows[0].id as string] ?? (rows[0].title as string);
    return { title, component: "page", props: { id: rows[0].id } };
  },

  async menu() {
    const rows = await sql()`
      select id::text, title, slug, is_home, sort from pages
      where status = 'published' and in_menu order by is_home desc, sort, title`;
    const tr = await titlesIn(rows.map((r) => r.id as string));
    return rows.map((r) => ({ title: tr[r.id as string] ?? (r.title as string), href: r.is_home ? "/" : `/${r.slug}`, order: r.is_home ? 0 : 10 + Number(r.sort) / 1000 }));
  },
};
export default server;

/** Заголовки страниц на языке страницы сайта (/en/...): id -> перевод. На основном языке - пусто. */
async function titlesIn(ids: string[]): Promise<Record<string, string>> {
  const L = await siteLang();
  if (L.lang === L.main) return {};
  const all = await loadTr("page", ids, L.lang);
  return Object.fromEntries([...all].filter(([, d]) => d.title?.t).map(([id, d]) => [id, d.title.t]));
}
