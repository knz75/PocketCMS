import { currentStaff } from "@/core/auth";
import { isPublicFile, readFile, staffCanSeeFile } from "@/core/files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Скачать файл. Без входа - только файлы из открытых полей опубликованных записей;
 * остальные (заявки, письма, скрытые поля) - сотрудникам. Всегда «скачать», не «открыть»:
 * файл не выполняется как страница сайта.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const f = await readFile(id);
  // Открытый файл сайта - всем; иначе сотруднику с доступом к блоку, где файл стоит.
  const staff = f ? await currentStaff().catch(() => null) : null;
  const allowed = f && ((await isPublicFile(id)) || (staff && (await staffCanSeeFile(staff, id))));
  if (!f || !allowed) return new Response("Not Found", { status: 404 });
  const ascii = f.name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return new Response(new Uint8Array(f.data), {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
      "cache-control": "private, max-age=3600",
    },
  });
}
