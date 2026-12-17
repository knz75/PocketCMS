import { FILE_RE, MEDIA_MIME, readUpload } from "@/core/media";

export const runtime = "nodejs";

/**
 * Отдаёт загруженные картинки и звук. Имя файла - случайное, поэтому файл никогда не меняется: кэш на год.
 * Запрос части файла (Range) - для звука: Safari без него не играет, а перемотка работает везде.
 */
export async function GET(req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  if (!FILE_RE.test(file)) return new Response("Not Found", { status: 404 });
  const data = await readUpload(file);
  if (!data) return new Response("Not Found", { status: 404 });
  const headers: Record<string, string> = {
    "content-type": MEDIA_MIME[file.split(".").pop()!],
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
    "accept-ranges": "bytes",
  };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (m && (m[1] || m[2])) {
    const size = data.length;
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    return new Response(new Uint8Array(data.subarray(start, end + 1)), { status: 206, headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}` } });
  }
  return new Response(new Uint8Array(data), { headers });
}
