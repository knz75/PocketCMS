import { getBlock } from "@/core/registry";
import { specOf } from "@/core/declarative/server";
import { isInstalled } from "@/core/db/settings";
import { FileError, MAX_FILE, saveFile } from "@/core/files";
import { clientIp, limiter } from "@/core/http/limit";
import { fail, json } from "../../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Посетитель прикладывает файл к заявке. Не больше 10 файлов за 10 минут с одного адреса.
// Файл без отправленной заявки удаляется через сутки; скачать его может только персонал.
const uploads = limiter("form-files", 10, 10 * 60_000);

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await isInstalled())) return fail("Сайт ещё не установлен", 409);
  const { id } = await ctx.params;
  const block = await getBlock(id);
  const spec = block && block.status === "active" ? specOf(block) : null;
  const hasFile = spec?.form?.fields.some((k) => spec.fields.find((f) => f.key === k)?.type === "file");
  if (!spec || !hasFile) return fail("Форма не найдена", 404);
  const ip = clientIp(req);
  if (uploads.blocked(ip)) return fail("Слишком много файлов. Попробуйте через несколько минут.", 429);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_FILE + 64 * 1024) return fail("Файл больше 10 МБ", 413);
  const f = (await req.formData().catch(() => null))?.get("file");
  if (!(f instanceof File)) return fail("Ожидается файл");
  uploads.hit(ip);
  try {
    const r = await saveFile(Buffer.from(await f.arrayBuffer()), f.name, "site");
    return json({ id: r.id, name: r.name, size: r.size });
  } catch (e) {
    if (e instanceof FileError) return fail(e.message);
    throw e;
  }
}
