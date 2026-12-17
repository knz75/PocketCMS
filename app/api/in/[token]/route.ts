import { NextResponse } from "next/server";
import { ingest, sourceByToken, type Incoming } from "@/core/automation";
import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { limiter } from "@/core/http/limit";
import { BodyTooLarge, readForm, readText } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX = 12 * 1024 * 1024;
const perToken = limiter("webhook_in", 60, 60_000);
const no = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/**
 * Входящий вебхук: внешний сервис (форма, магазин, Zapier/Make, свой скрипт) шлёт сюда JSON или форму -
 * в блоке появляется запись. Адрес секретный: кто его знает, тот может добавлять записи (и только это).
 * JSON: {"name": "...", "phone": "...", "files": [{"name": "a.pdf", "data": "<base64>"}]}; форма multipart - файлы как есть.
 */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const src = await sourceByToken(token);
  if (!src) return no("Not found", 404);
  if (!src.enabled) return no("Disabled", 403);
  if (await perToken.take(src.id)) return no("Too many requests", 429);
  const type = req.headers.get("content-type") ?? "";
  const it: Incoming = { values: {}, files: [] };
  try {
    if (type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded")) {
      const form = await readForm(req, MAX);
      if (!form) return no("Bad form", 400);
      for (const [k, v] of form.entries()) {
        if (typeof v === "string") it.values[k] = v;
        else if (v.size) it.files!.push({ name: v.name, bytes: Buffer.from(await v.arrayBuffer()) });
      }
    } else {
      const text = await readText(req, MAX);
      const body = JSON.parse(text || "{}");
      if (!body || typeof body !== "object" || Array.isArray(body)) return no("JSON object expected", 400);
      for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
        if (k === "files" && Array.isArray(v)) {
          for (const f of v.slice(0, 5) as { name?: unknown; data?: unknown }[])
            if (typeof f?.data === "string") it.files!.push({ name: String(f.name ?? "file"), bytes: Buffer.from(f.data, "base64") });
        } else it.values[k] = v;
      }
    }
  } catch (e) {
    if (e instanceof BodyTooLarge) return no("Too large", 413);
    return no("Bad request body", 400);
  }
  if (!Object.keys(it.values).length && !it.files!.length) return no("Empty", 400);
  const r = await ingest(src, [it]);
  if (!r.added) return no(r.errors[0] ?? "Not saved", 422);
  await dispatch(serverModules);
  return NextResponse.json({ ok: true });
}
