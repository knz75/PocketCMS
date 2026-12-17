import { BackupError, createBackup, inspectBackup, listSaved, MAX_BACKUP, readSaved, restoreBackup, saveCopy } from "@/core/backup";
import { fail, guardAdmin, json, readJson } from "../_lib";
import { BodyTooLarge, readForm } from "@/core/http/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const attachment = (buf: Buffer, name: string) =>
  new Response(new Uint8Array(buf), {
    headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });

const err = (e: unknown) => {
  if (e instanceof BackupError) return fail(e.message, 422);
  console.error("[backup]", e);
  return fail("Не получилось - подробности в журнале сервера", 500);
};

/** Список сохранённых копий или скачать одну (?file=). Только владелец. */
export async function GET(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  const file = new URL(req.url).searchParams.get("file");
  try {
    if (file) return attachment(readSaved(file), file);
    return json({ saved: listSaved() });
  } catch (e) {
    return err(e);
  }
}

/**
 * op=create {password?} - скачать новую копию;
 * op=save - сохранить копию на диск сейчас;
 * multipart (file, password, op=inspect|restore) или op=restore_saved {file} - восстановить.
 */
export async function POST(req: Request) {
  const denied = await guardAdmin();
  if (denied) return denied;
  try {
    if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      const form = await readForm(req, MAX_BACKUP + 64 * 1024).catch((e) => (e instanceof BodyTooLarge ? "big" : null));
      if (form === "big") return fail("Файл слишком большой", 413);
      const f = form?.get("file");
      if (!form || !(f instanceof File)) return fail("Выберите файл копии");
      if (f.size > MAX_BACKUP) return fail("Файл слишком большой", 413);
      const buf = Buffer.from(await f.arrayBuffer());
      if (form.get("op") === "inspect") return json({ ok: true, info: await inspectBackup(buf) });
      const before = await saveCopy("before-restore");
      const r = await restoreBackup(buf, String(form.get("password") ?? "") || null);
      return json({ ok: true, ...r, before });
    }
    const b = await readJson(req);
    if (b.op === "create") {
      const pw = typeof b.password === "string" && b.password ? b.password : null;
      const name = `cms-${new Date().toISOString().slice(0, 10)}${pw ? "-keys" : ""}.cmsbackup`;
      return attachment(await createBackup({ password: pw }), name);
    }
    if (b.op === "save") return json({ ok: true, file: await saveCopy("auto") });
    if (b.op === "restore_saved") {
      const buf = readSaved(String(b.file ?? ""));
      const before = await saveCopy("before-restore");
      return json({ ok: true, ...(await restoreBackup(buf, null)), before });
    }
    return fail("Неизвестная операция");
  } catch (e) {
    return err(e);
  }
}
