import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

// Своя папка данных и ключ: рабочая data/ не трогается.
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cms-install-test-"));
process.env.CMS_DATA_DIR = DIR;
process.env.SECRETS_KEY = crypto.randomBytes(32).toString("base64");

const { createBackup } = await import("@/core/backup");
const { createUser, countUsers } = await import("@/core/auth");
const { setSetting } = await import("@/core/db/settings");
const route = await import("@/app/api/install/[step]/route");
const { checkEnvironment } = await import("@/core/system/env-check");

const post = (step: string, body: BodyInit, headers: Record<string, string> = {}) =>
  route.POST(new Request(`http://x/api/install/${step}`, { method: "POST", body, headers }), { params: Promise.resolve({ step }) });

function form(buf: Buffer) {
  const fd = new FormData();
  fd.append("file", new File([new Uint8Array(buf)], "site.cmsbackup"));
  return fd;
}

describe("установка: перенос готового сайта из копии", () => {
  useTestDb();

  it("копия с компьютера восстанавливается в пустую базу на хостинге; второй раз - отказ", async () => {
    // «компьютер»: готовый сайт
    await createUser("owner@site.test", "password123", "admin");
    await setSetting("project_name", "Мой сайт");
    await setSetting("install_done", true);
    const buf = await createBackup();
    // «хостинг»: пустая база после шага 1
    await sql()`delete from users`;
    await sql()`delete from settings`;
    expect(await countUsers("admin")).toBe(0);

    const r = await post("restore", form(buf));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, redirect: "/login" });
    expect(await countUsers("admin")).toBe(1);
    const [s] = await sql()`select value from settings where key = 'project_name'`;
    expect(s.value).toBe("Мой сайт");
    // установка завершена - установщик закрыт, чужой сайт копией не перезаписать
    expect((await post("restore", form(buf))).status).toBe(404);
  });

  it("проверка сервера: Node.js, память; на хостинге со стираемым диском - предупреждения", () => {
    const ok = checkEnvironment();
    expect(ok.find((i) => i.text.startsWith("Node.js"))?.level).toBe("ok");
    expect(ok.some((i) => /стирает диск/.test(i.text))).toBe(false);
    const db = process.env.DATABASE_URL;
    const key = process.env.SECRETS_KEY;
    process.env.CMS_EPHEMERAL_DISK = "1";
    delete process.env.DATABASE_URL;
    delete process.env.SECRETS_KEY;
    try {
      const items = checkEnvironment();
      expect(items.find((i) => /стирает диск/.test(i.text))?.level).toBe("error");
      const k = items.find((i) => i.text.includes("SECRETS_KEY"));
      expect(k?.level).toBe("warn");
      expect(String(k?.vars?.key)).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    } finally {
      process.env.DATABASE_URL = db;
      process.env.SECRETS_KEY = key;
      delete process.env.CMS_EPHEMERAL_DISK;
    }
  });
});
