import { deleteSource, listSources, newToken, pollSources, saveSource, setSourceEnabled, sourceKinds } from "@/core/automation";
import { listBlocks } from "@/core/registry";
import type { BlockSpec } from "@/core/declarative/spec";
import { fail, guardAdmin, json, readJson } from "../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Подключения (только владелец): откуда в блоки приходят записи - почта, вебхук. */
export async function GET() {
  const denied = await guardAdmin();
  if (denied) return denied;
  const blocks = (await listBlocks())
    .filter((b) => b.kind === "declarative" && b.spec && b.status === "active")
    .map((b) => {
      const s = b.spec as BlockSpec;
      return { id: b.id, title: b.title, fields: s.fields.map((f) => ({ key: f.key, label: f.label, type: f.type })) };
    });
  const kinds = sourceKinds().map((k) => ({ kind: k.kind, label: k.label, fields: k.fields, values: k.values }));
  return json({ sources: await listSources(), kinds, blocks });
}

export async function POST(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const b = await readJson(req);
  const id = String(b.id ?? "");
  switch (b.op) {
    case "save": {
      const r = await saveSource(b.source);
      return json(r, r.ok ? 200 : 422);
    }
    case "delete":
      await deleteSource(id);
      return json({ ok: true });
    case "toggle":
      await setSourceEnabled(id, b.enabled === true);
      return json({ ok: true });
    case "token": {
      const token = await newToken(id);
      return token ? json({ ok: true, token }) : fail("Не найдено", 404);
    }
    case "poll":
      return json({ ok: true, ...(await pollSources(id)) });
  }
  return fail("Неизвестная операция");
}
