import { NextResponse } from "next/server";
import { getBlock, listBlocks } from "@/core/registry";
import { canUseBlock } from "@/core/auth";
import { specOf } from "@/core/declarative/server";
import { getRecord } from "@/core/declarative/records";
import { dispatch } from "@/core/bus";
import { serverModules } from "@/blocks/_generated/server";
import {
  anyMethod, createPayment, getPaymentById, listPayments, methodsInfo, recordDefaults, removePaypal, removeStripe, removeTransfer,
  saveBlockPay, savePaypal, saveStripe, saveTransfer, setStatusManually,
} from "@/core/payments";
import { applyPlan, planPayments } from "@/core/payments/ai";
import { kick } from "@/core/notify/rules";
import type { BlockSpec } from "@/core/declarative/spec";
import { fail, guardAdmin, guardBlock, json, readJson } from "../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Запись блока + право на неё. */
async function recordAccess(blockId: string, recordId: string, write: boolean) {
  const u = await guardBlock(blockId, write);
  if (u instanceof NextResponse) return u;
  const canWrite = canUseBlock(u, blockId, true);
  const block = await getBlock(blockId);
  const spec = block ? specOf(block) : null;
  if (!spec) return fail("Блок не найден", 404);
  const rec = await getRecord(spec, recordId).catch(() => null);
  if (!rec) return fail("Запись не найдена", 404);
  return { spec, rec, canWrite };
}

/**
 * GET ?block=&record= - платежи записи (сотрудник с доступом к блоку);
 * GET без параметров - всё для раздела «Оплата» (владелец).
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const blockId = q.get("block");
  const recordId = q.get("record");
  if (blockId && recordId) {
    const a = await recordAccess(blockId, recordId, false);
    if (a instanceof NextResponse) return a;
    const def = await recordDefaults(a.spec, a.rec);
    return json({ enabled: await anyMethod(), can_write: a.canWrite, defaults: def, currency: (await methodsInfo()).currency, items: await listPayments({ record_id: a.rec.id }) });
  }
  const denied = await guardAdmin();
  if (denied) return denied;
  const blocks = (await listBlocks())
    .filter((b) => b.kind === "declarative" && b.spec && b.status === "active")
    .map((b) => {
      const s = b.spec as BlockSpec;
      return {
        id: b.id, title: b.title, form: !!s.form, statuses: s.statuses ?? [],
        numbers: s.fields.filter((f) => f.type === "number").map((f) => ({ key: f.key, label: f.label })),
        checks: s.fields.filter((f) => f.type === "checkbox").map((f) => ({ key: f.key, label: f.label })),
      };
    });
  return json({ methods: await methodsInfo(), blocks, items: await listPayments({ limit: 200 }) });
}

export async function POST(req: Request) {
  const b = await readJson(req);
  const op = String(b.op ?? "");

  // Отметка оплаты: по записи - сотрудник с правом записи в блок, отдельная ссылка - владелец.
  if (op === "status") {
    const p = await getPaymentById(String(b.id ?? ""));
    if (!p) return fail("Платёж не найден", 404);
    if (p.block_id && p.record_id) {
      const a = await recordAccess(p.block_id, p.record_id, true);
      if (a instanceof NextResponse) return a;
    } else {
      const denied = await guardAdmin();
      if (denied) return denied;
    }
    const r = await setStatusManually(p, b.status);
    await dispatch(serverModules);
    kick();
    return json(r, r.ok ? 200 : 409);
  }

  // Ссылка на оплату по записи блока.
  if (op === "create" && typeof b.block === "string" && b.block) {
    const a = await recordAccess(b.block, String(b.record ?? ""), true);
    if (a instanceof NextResponse) return a;
    if (!(await anyMethod())) return fail("Сначала включите хотя бы один способ оплаты в разделе «Оплата»", 409);
    const def = await recordDefaults(a.spec, a.rec);
    const r = await createPayment({ title: b.title || def.title, amount: b.amount ?? def.amount ?? undefined, block_id: a.spec.id, record_id: a.rec.id });
    return json(r, r.ok ? 200 : 422);
  }

  // Остальное - только владелец.
  const denied = await guardAdmin();
  if (denied) return denied;
  switch (op) {
    case "create": {
      if (!(await anyMethod())) return fail("Сначала включите хотя бы один способ оплаты", 409);
      const r = await createPayment({ title: b.title, amount: b.amount });
      return json(r, r.ok ? 200 : 422);
    }
    case "paypal_save":
      return json(await savePaypal(b));
    case "paypal_remove":
      await removePaypal();
      return json({ ok: true });
    case "transfer_save": {
      const r = await saveTransfer(b);
      return json(r, r.ok ? 200 : 422);
    }
    case "transfer_remove":
      await removeTransfer();
      return json({ ok: true });
    case "stripe_save":
      return json(await saveStripe(b));
    case "stripe_remove":
      await removeStripe();
      return json({ ok: true });
    case "block_save": {
      const block = await getBlock(String(b.block ?? ""));
      const spec = block ? specOf(block) : null;
      if (!spec) return fail("Блок не найден", 404);
      const r = await saveBlockPay(spec, b.cfg);
      return json(r, r.ok ? 200 : 422);
    }
    case "ai_plan":
      return json(await planPayments(String(b.text ?? "")));
    case "ai_apply":
      return json(await applyPlan(b.plan, String(b.text ?? "")));
  }
  return fail("Неизвестная операция");
}
