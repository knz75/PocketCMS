import { NextResponse } from "next/server";
import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import { installDeclarativeBlocks } from "@/core/registry";
import { specToManifest } from "@/core/declarative/spec";
import { checkPlan } from "@/core/declarative/designer";
import { activeBlockServer, fail, guardAdmin, json, readJson } from "../../_lib";
import { designContext } from "../_ctx";
import { channelsInfo } from "@/core/notify/channels";
import { saveRule } from "@/core/notify/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Поставить план проектировщика: сначала проверяется всё, потом блоки записываются
 * и включаются (одной транзакцией - всё или ничего), потом создаётся новая главная из секций (старая страница остаётся, просто
 * перестаёт быть главной).
 */
export async function POST(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const b = await readJson(req);
  if (JSON.stringify(b).length > 600 * 1024) return fail("План слишком большой", 413);
  const check = checkPlan({ blocks: b.blocks, home: b.with_home === false ? null : b.home, notify: b.notify }, await designContext());
  if (!check.ok) return json({ ok: false, errors: check.errors }, 422);
  const { blocks, home, notify } = check.plan;

  // Блоки плана - одной транзакцией: при ошибке не остаётся половины системы.
  let installed: string[];
  try {
    installed = await installDeclarativeBlocks(blocks.map((s) => ({ manifest: specToManifest(s), spec: s })));
  } catch (e) {
    return json({ ok: false, installed: [], error: `Ничего не установлено: ${(e as Error).message}` }, 409);
  }

  let homeNote: string | null = null;
  if (home) {
    const pages = await activeBlockServer("pages");
    if (pages instanceof NextResponse || !pages.apply) homeNote = "Главная не собрана: включите блок «Страницы» и добавьте секции вручную.";
    else {
      let done = false;
      for (const slug of ["glavnaya", "home", "start", `glavnaya-${Date.now() % 10000}`]) {
        const r = await pages.apply({ draft: { title: home.title, slug, body: "", is_home: true, in_menu: false, status: "published", sections: home.sections } });
        if (r.ok) {
          done = true;
          break;
        }
        if (!r.errors?.some((e) => e.field === "slug")) {
          homeNote = `Главная не собрана: ${r.errors?.map((e) => e.message).join("; ")}`;
          break;
        }
      }
      if (!done && !homeNote) homeNote = "Главная не собрана: не нашлось свободного адреса.";
    }
  }
  // Уведомления: правила создаются, только если уже есть куда слать.
  let rules = 0;
  let notifyNote: string | null = null;
  if (notify?.length) {
    const ch = await channelsInfo();
    const target = ch.telegram.connected && ch.telegram.chat ? { channel: "telegram", target: ch.telegram.chat } : ch.email.connected ? { channel: "email", target: ch.email.from } : null;
    if (!target) notifyNote = "Уведомления не включены: подключите Telegram или почту в разделе «Уведомления» и добавьте правила там.";
    else for (const n of notify) if ((await saveRule({ block_id: n.block, event: n.event, stage: n.stage, ...target })).ok) rules++;
  }
  await dispatch(serverModules);
  return json({ ok: true, installed, home: home && !homeNote, rules, note: [homeNote, notifyNote].filter(Boolean).join(" ") || null, notes: [homeNote, notifyNote].filter(Boolean) });
}
