import { attachmentsForAi } from "@/core/attach";
import { decodeAttachments } from "@/core/declarative/master";
import { designSystem, type Plan } from "@/core/declarative/designer";
import { currentCapabilities } from "@/core/capabilities";
import { getSettings } from "@/core/db/settings";
import { fail, guardAdmin, json, readJson } from "../../_lib";
import { designContext } from "../_ctx";
import { JSON_MAX_ATTACH } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WHY: Record<string, string> = {
  disabled: "ИИ не подключён. Включите его в настройках ИИ (кнопка «ИИ» вверху схемы).",
  limit: "Лимит запросов к ИИ на сегодня исчерпан.",
  provider: "ИИ сейчас не отвечает. Попробуйте ещё раз через минуту.",
  invalid: "ИИ ответил непонятно. Попробуйте описать иначе.",
};

/** Проектировщик: разговор -> вопросы или план системы. Ничего не ставит. */
export async function POST(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const b = await readJson(req, JSON_MAX_ATTACH);
  const messages = (Array.isArray(b.messages) ? b.messages : [])
    .filter((m: { role?: unknown; content?: unknown }) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map((m: { role: "user" | "assistant"; content: string }) => ({ role: m.role, content: m.content }));
  if (!messages.length || messages[messages.length - 1].role !== "user") return fail("Расскажите, как вы работаете");
  const current = b.current && typeof b.current === "object" && Array.isArray((b.current as Plan).blocks) ? (b.current as Plan) : null;
  const ctx = await designContext();
  const att = await attachmentsForAi(decodeAttachments(b.attachments));
  const res = await designSystem({ messages, current, ctx, language: (await getSettings()).language ?? "ru", caps: await currentCapabilities(), attachments: att });
  if (!res.ok) return fail(WHY[res.reason] ?? res.error, res.reason === "disabled" ? 409 : 502);
  // Названия установленных блоков - чтобы план показывал «связан с «Клиенты»», а не с id.
  return json({ ...res, ...(att.errors.length ? { attach_errors: att.errors } : {}), installed: ctx.installed.map((b) => ({ id: b.id, title: b.title })) });
}
