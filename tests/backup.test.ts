import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { saveDeclarativeBlock } from "@/core/registry";
import { saveRecord } from "@/core/declarative/records";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

// Отдельная временная папка данных и ключ: рабочая data/ не трогается.
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cms-backup-test-"));
process.env.CMS_DATA_DIR = DIR;
process.env.SECRETS_KEY = crypto.randomBytes(32).toString("base64");

const { createBackup, inspectBackup, restoreBackup, saveCopy, listSaved, readSaved } = await import("@/core/backup");
const { setSecret, getSecret } = await import("@/core/secrets");
const { saveUpload } = await import("@/core/media");
const { saveRule } = await import("@/core/notify/rules");

const clients: BlockSpec = {
  format: 1, id: "clients", title: "Клиенты", version: "1.0.0", item: { name: "Клиент", plural: "Клиенты" },
  fields: [{ key: "name", label: "Имя", type: "text", required: true }, { key: "photo", label: "Фото", type: "image" }],
  title_field: "name",
};
const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");

describe("резервные копии", () => {
  useTestDb();
  let photoId = "";
  let photoFile = "";
  beforeAll(async () => {
    await saveDeclarativeBlock(specToManifest(clients), clients);
    const m = await saveUpload(PNG, "a.png");
    photoId = m.id;
    photoFile = m.url.replace("/media/", "");
    for (const n of ["Анна", "Пётр"]) await saveRecord(clients, { data: { name: n, photo: n === "Анна" ? photoId : null } });
    await setSecret(null, "telegram_token", "123:SECRET");
    await saveRule({ block_id: "clients", event: "created", channel: "telegram", target: "42" });
    await sql()`insert into settings (key, value) values ('install_done', 'true'::jsonb) on conflict (key) do update set value = excluded.value`;
  });

  it("копия без пароля: ключей в файле нет; восстановление возвращает данные и картинки", async () => {
    const buf = await createBackup();
    const text = zlib.gunzipSync(buf).toString("utf8");
    expect(text).not.toContain("SECRET");
    expect(text).not.toContain("value_encrypted");
    const info = await inspectBackup(buf);
    expect(info).toMatchObject({ counts: { blocks: 1, records: 2, media: 1 }, has_keys: false, newer: false });

    // всё испортить
    await sql()`delete from block_records`;
    await sql()`delete from rules`;
    fs.rmSync(path.join(DIR, "uploads", photoFile));
    await sql()`insert into sessions (token_hash, user_id, expires_at) select 'x', id, now() + interval '1 day' from users limit 1`.catch(() => {});

    const r = await restoreBackup(buf, null);
    expect(r.uploads).toBe(1);
    const names = (await sql()`select data->>'name' as n from block_records order by 1`).map((x) => x.n);
    expect(names).toEqual(["Анна", "Пётр"]);
    expect(await sql()`select id from rules`).toHaveLength(1);
    expect(fs.existsSync(path.join(DIR, "uploads", photoFile))).toBe(true);
    expect(await sql()`select 1 from sessions`).toHaveLength(0); // все входы сброшены
    expect(await getSecret(null, "telegram_token")).toBe("123:SECRET"); // ключи остались нынешние
    // счётчики продолжаются: новые события и записи сохраняются
    const n = await saveRecord(clients, { data: { name: "Новый" } });
    expect(n.ok).toBe(true);
    const [{ last }] = await sql()`select last_event as last from rules_cursor`;
    expect(Number(last)).toBeGreaterThan(0);
  });

  it("хостинг стёр диск: картинка отдаётся из базы, попадает в копию; старые картинки переносятся в базу", async () => {
    const { readUpload, syncUploadsToDb } = await import("@/core/media");
    fs.rmSync(path.join(DIR, "uploads"), { recursive: true, force: true });
    expect(await readUpload(photoFile)).toEqual(PNG); // из базы
    expect(fs.existsSync(path.join(DIR, "uploads", photoFile))).toBe(true); // и снова в кэше
    fs.rmSync(path.join(DIR, "uploads"), { recursive: true, force: true });
    const text = zlib.gunzipSync(await createBackup()).toString("utf8");
    expect(text).toContain(photoFile);
    expect(text).toContain(PNG.toString("base64"));
    // картинка, загруженная старой версией только на диск, переезжает в базу при старте
    await sql()`delete from media_data`;
    await readUpload(photoFile).catch(() => null);
    fs.mkdirSync(path.join(DIR, "uploads"), { recursive: true });
    fs.writeFileSync(path.join(DIR, "uploads", photoFile), PNG);
    expect(await syncUploadsToDb()).toBe(1);
    expect(await syncUploadsToDb()).toBe(0);
  });

  it("копия с паролем переносит ключи на другой компьютер; неверный пароль - отказ без изменений", async () => {
    const buf = await createBackup({ password: "очень-секретно" });
    expect(zlib.gunzipSync(buf).toString("utf8")).not.toContain("SECRET");
    expect((await inspectBackup(buf)).has_keys).toBe(true);
    // «другой компьютер» - другой ключ шифрования
    process.env.SECRETS_KEY = crypto.randomBytes(32).toString("base64");
    await expect(restoreBackup(buf, "не тот")).rejects.toThrow("Неверный пароль копии");
    await expect(restoreBackup(buf, null)).rejects.toThrow("защищена паролем");
    expect(await sql()`select 1 from block_records`).toHaveLength(3); // ничего не изменилось
    await restoreBackup(buf, "очень-секретно");
    expect(await getSecret(null, "telegram_token")).toBe("123:SECRET");
    await expect(createBackup({ password: "short" })).rejects.toThrow("не короче 8");
  });

  it("чужой файл, копия из новой версии и опасные имена файлов отклоняются", async () => {
    await expect(restoreBackup(Buffer.from("hello"), null)).rejects.toThrow("Это не файл копии");
    const raw = JSON.parse(zlib.gunzipSync(await createBackup()).toString("utf8"));
    const pack = (o: unknown) => zlib.gzipSync(Buffer.from(JSON.stringify(o)));
    await expect(restoreBackup(pack({ ...raw, migrations: [...raw.migrations, "999_future.sql"] }), null)).rejects.toThrow("более новой версии");
    expect((await inspectBackup(pack({ ...raw, migrations: [...raw.migrations, "999_future.sql"] }))).newer).toBe(true);
    await expect(restoreBackup(pack({ ...raw, uploads: { "../../evil.js": "AAAA" } }), null)).rejects.toThrow("недопустимым именем");
    // таблица, которой нет в базе, - пропускается, а не исполняется
    const r = await restoreBackup(pack({ ...raw, tables: { ...raw.tables, 'x"; drop table users; --': [{ a: 1 }] } }), null);
    expect(r.rows).toBeGreaterThan(0);
    expect(await sql()`select 1 from users`.catch(() => null)).not.toBeNull();
  });

  it("копия из старой версии (без новых колонок) восстанавливается: недостающее заполняется по умолчанию", async () => {
    const raw = JSON.parse(zlib.gunzipSync(await createBackup()).toString("utf8"));
    for (const r of raw.tables.block_records) delete r.stage_at;
    raw.migrations = raw.migrations.filter((m: string) => !m.startsWith("011"));
    await restoreBackup(zlib.gzipSync(Buffer.from(JSON.stringify(raw))), null);
    const rows = await sql()`select stage_at from block_records`;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.stage_at)).toBe(true);
  });

  it("копии на диске: сохраняются, читаются, лишние автокопии удаляются, чужие имена не читаются", async () => {
    const f = await saveCopy("auto");
    expect(listSaved()[0].file).toBe(f);
    expect(readSaved(f).length).toBeGreaterThan(100);
    expect(() => readSaved("../config.json")).toThrow("Нет такой копии");
    for (let i = 0; i < 9; i++) {
      fs.writeFileSync(path.join(DIR, "backups", `auto-2020-01-0${i}T00-00-00.cmsbackup`), "x");
    }
    await saveCopy("auto");
    expect(listSaved().filter((s) => s.file.startsWith("auto-"))).toHaveLength(7);
  });
});
