import { FILE_RE, readUpload } from "@/core/media";

export const runtime = "nodejs";

const MIME: Record<string, string> = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" };

/** Отдаёт загруженные картинки. Имя файла - случайное, поэтому файл никогда не меняется: кэш на год. */
export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  if (!FILE_RE.test(file)) return new Response("Not Found", { status: 404 });
  const data = await readUpload(file);
  if (data) {
    return new Response(new Uint8Array(data), {
      headers: {
        "content-type": MIME[file.split(".").pop()!],
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      },
    });
  }
  return new Response("Not Found", { status: 404 });
}
