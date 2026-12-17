import { attachmentsForAi } from "@/core/attach";
import { decodeAttachments } from "@/core/declarative/master";
import { getSettings } from "@/core/db/settings";
import { currentCapabilities } from "@/core/capabilities";
import { getBlock, listBlocks, scanManifests } from "@/core/registry";
import { blockInfo, buildBlock } from "@/core/declarative/builder";
import { specPaths, type BlockSpec } from "@/core/declarative/spec";
import { fail, guardAdmin, json, readJson } from "../../_lib";
import { JSON_MAX_ATTACH } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Конструктор блоков: { message, draft?, edit_id? } -> черновик описания блока.
 * Ничего не устанавливает: ставит пользователь кнопкой (через /api/blocks/upload).
 */
export async function POST(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const b = await readJson(req, JSON_MAX_ATTACH);
  const files = decodeAttachments(b.attachments);
  const message = String(b.message ?? "").trim() || (files.length ? "Сделай блок по вложению." : "");
  if (!message) return fail("Опишите блок словами");
  const att = await attachmentsForAi(files);

  const all = await listBlocks();
  const editId = typeof b.edit_id === "string" ? b.edit_id : null;
  let current: BlockSpec | null = null;
  let installed: BlockSpec | null = null;
  if (editId) {
    const blk = await getBlock(editId);
    if (!blk || blk.kind !== "declarative") return fail("Изменять с ИИ можно только загруженные блоки", 404);
    current = installed = blk.spec as BlockSpec;
  }
  // Черновик из прошлого шага диалога - только контекст для ИИ; результат всё равно проверяется.
  if (b.draft && typeof b.draft === "object" && Array.isArray((b.draft as BlockSpec).fields)) current = b.draft as BlockSpec;
  const id = editId ?? null;
  const takenIds = [...new Set([...all.map((x) => x.id), ...(await scanManifests()).map((m) => m.id)])].filter((x) => x !== id);
  const takenPaths = all
    .filter((x) => x.kind === "declarative" && x.id !== id)
    .flatMap((x) => (x.spec ? specPaths(x.spec as BlockSpec) : []));

  const others = all.filter((x) => x.kind === "declarative" && x.id !== id && x.spec).map((x) => x.spec as BlockSpec);
  const blocks = others.map(blockInfo);
  const specs = Object.fromEntries(others.map((x) => [x.id, x]));
  const res = await buildBlock({ message, current, installed, takenIds, takenPaths, blocks, specs, language: (await getSettings()).language ?? "ru", caps: await currentCapabilities(), attachments: att });
  if (!res.ok) {
    const why: Record<string, string> = {
      disabled: "ИИ не подключён. Подключите его в разделе «ИИ» - или загрузите готовый файл блока.",
      quota: "Месячный лимит запросов к ИИ исчерпан.",
      invalid: "ИИ ответил не по формату. Попробуйте описать блок проще или ещё раз.",
      error: "ИИ сейчас недоступен (нет связи или неверный ключ).",
    };
    return fail(why[res.reason] ?? res.error, res.reason === "disabled" ? 409 : 502);
  }
  return json({ ...res, ...(att.errors.length ? { say: `${att.errors.join("; ")}. ${res.say}` } : {}) });
}
