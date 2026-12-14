import { channelsInfo, findTelegramChats, removeEmail, removeTelegram, saveEmail, saveTelegram, sendTest } from "@/core/notify/channels";
import { deleteRule, kick, listRules, recentNotifications, retryNotification, RULE_EVENTS, saveRule, setRuleEnabled } from "@/core/notify/rules";
import { listBlocks } from "@/core/registry";
import { RULE_ACTIONS } from "@/core/automation/actions";
import type { BlockSpec } from "@/core/declarative/spec";
import { fail, guardAdmin, json, readJson } from "../_lib";
import { serverAdminLang } from "@/core/i18n/server";
import { setSetting } from "@/core/db/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Уведомления (только владелец): каналы, правила, журнал. */
export async function GET() {
  const denied = await guardAdmin();
  if (denied) return denied;
  const blocks = (await listBlocks())
    .filter((b) => b.kind === "declarative" && b.spec)
    .map((b) => {
      const s = b.spec as BlockSpec;
      return { id: b.id, title: b.title, active: b.status === "active", form: !!s.form, statuses: s.statuses ?? [], fields: s.fields.map((f) => ({ key: f.key, label: f.label, type: f.type, ...(f.options ? { options: f.options } : {}) })) };
    });
  return json({ channels: await channelsInfo(), rules: await listRules(), blocks, events: RULE_EVENTS, actions: RULE_ACTIONS, log: await recentNotifications() });
}

export async function POST(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const b = await readJson(req);
  // Сообщения владельцу - на языке того, кто настраивает уведомления.
  await setSetting("notify_lang", await serverAdminLang());
  const str = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : null);
  switch (b.op) {
    case "telegram_save":
      return json(await saveTelegram(str("token") || null, str("chat")));
    case "telegram_chats":
      return json(await findTelegramChats());
    case "telegram_remove":
      await removeTelegram();
      return json({ ok: true });
    case "email_save":
      return json(await saveEmail(b));
    case "email_remove":
      await removeEmail();
      return json({ ok: true });
    case "test": {
      const ch = b.channel === "email" ? "email" : "telegram";
      return json(await sendTest(ch, String(b.target ?? "").trim()));
    }
    case "rule_save": {
      const r = await saveRule(b.rule);
      return json(r, r.ok ? 200 : 422);
    }
    case "rule_delete":
      await deleteRule(String(b.id ?? ""));
      return json({ ok: true });
    case "rule_toggle":
      await setRuleEnabled(String(b.id ?? ""), b.enabled === true);
      return json({ ok: true });
    case "retry":
      await retryNotification(Number(b.id));
      kick();
      return json({ ok: true });
  }
  return fail("Неизвестная операция");
}
