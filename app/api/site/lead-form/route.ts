import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { getBlock, listBlocks, saveDeclarativeBlock, scanManifests, setBlockStatus } from "@/core/registry";
import { checkSpec, specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { channelsInfo } from "@/core/notify/channels";
import { listRules, saveRule } from "@/core/notify/rules";
import { fail, guardAdmin, json } from "../../_lib";
import { LEADS_SPEC } from "@/core/site/leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * «Создать форму заявки» из секции «Форма»: подключает блок «Заявки с сайта» (если его ещё нет)
 * и, если уведомления уже подключены, правило «новая заявка → вам в Telegram / на почту».
 */
export async function POST() {
  const denied = await guardAdmin();
  if (denied) return denied;
  const id = LEADS_SPEC.id;
  try {
    const existing = await getBlock(id);
    if (!existing) {
      const all = await listBlocks();
      const builtIn = [...new Set([...all.filter((b) => b.kind !== "declarative").map((b) => b.id), ...(await scanManifests()).map((m) => m.id)])];
      const res = checkSpec(LEADS_SPEC, { takenIds: builtIn, knownBlocks: all.filter((b) => b.kind === "declarative").map((b) => b.id) });
      if (!res.ok) return fail(res.errors.map((e) => e.message).join("; "), 422);
      await saveDeclarativeBlock(specToManifest(res.spec as BlockSpec), res.spec);
    } else if (existing.kind !== "declarative") return fail("Имя «leads» занято другим блоком", 409);
    if (existing?.status !== "active") await setBlockStatus(id, "active");
  } catch (e) {
    return fail(`Не получилось подключить блок заявок: ${(e as Error).message}`, 409);
  }
  // Уведомление о новой заявке - если есть куда слать и такого правила ещё нет.
  let notify: "telegram" | "email" | null = null;
  const ch = await channelsInfo();
  const target = ch.telegram.connected && ch.telegram.chat ? { channel: "telegram", target: ch.telegram.chat } : ch.email.connected ? { channel: "email", target: ch.email.from } : null;
  if (target) {
    const has = (await listRules()).some((r) => r.block_id === id && r.event === "created_site");
    if (has || (await saveRule({ block_id: id, event: "created_site", ...target })).ok) notify = target.channel as "telegram" | "email";
  }
  await dispatch(serverModules);
  return json({ ok: true, id, title: LEADS_SPEC.title, notify });
}
