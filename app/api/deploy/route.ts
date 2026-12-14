import { getSettings } from "@/core/db/settings";
import { checkConnection, cleanInput, currentJob, DeployError, forgetServer, startDeploy } from "@/core/deploy";
import { fail, guardAdmin, json, readJson } from "../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Ход переноса и последний сервер (без пароля). Только владелец. */
export async function GET() {
  const denied = await guardAdmin();
  if (denied) return denied;
  return json({ job: currentJob(), saved: (await getSettings()).deploy ?? null });
}

/** op=check - проверить подключение; op=start - начать перенос; op=forget - забыть ключ сервера. */
export async function POST(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const b = await readJson(req);
  if (b.op === "forget") {
    await forgetServer();
    return json({ ok: true });
  }
  const c = cleanInput(b);
  if (!c.ok) return json(c, 422);
  if (b.op === "check") return json(await checkConnection(c.input));
  if (b.op === "start") {
    try {
      return json({ ok: true, job: startDeploy(c.input) });
    } catch (e) {
      return fail(e instanceof DeployError ? e.message : "Не удалось начать", 409);
    }
  }
  return fail("Неизвестная операция");
}
