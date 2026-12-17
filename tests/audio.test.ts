import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cleanSections } from "@/core/sections";
import { pageTexts } from "@/core/translate/texts";
import { useTestDb } from "./db";

// Своя временная папка данных: кэш звука на диске не попадает в рабочую data/.
process.env.CMS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cms-audio-test-"));
const { detectMedia, saveUpload } = await import("@/core/media");
const { GET } = await import("@/app/media/[file]/route");

const ID = crypto.randomUUID();
// MP3 с тегом ID3 и кадром без тега; PNG - для сравнения
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(997, 7)]);
const MP3_RAW = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(500)]);
const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");

describe("секция «Аудио»", () => {
  const clean = (s: unknown) => cleanSections([s], [], []);
  it("звук и надпись сохраняются, без звука - ошибка, надпись переводится", () => {
    const r = clean({ type: "audio", variant: "button", title: "Позвоните нам", audio_id: ID.toUpperCase(), button_label: "Позвонить", button_href: "ignored" });
    expect(r.errors).toEqual([]);
    expect(r.sections[0]).toEqual({ type: "audio", variant: "button", title: "Позвоните нам", audio_id: ID, button_label: "Позвонить" });
    expect(clean({ type: "audio", title: "Без звука" }).errors.map((e) => e.message)).toEqual(["Секция 1 «Аудио»: загрузите звук"]);
    expect(clean({ type: "audio", audio_id: "../../etc/passwd" }).errors).toHaveLength(1);
    expect(pageTexts({ sections: r.sections }).map((t) => t.path)).toEqual(["sections.0.title", "sections.0.button_label"]);
  });

  it("тип по содержимому: звук не пройдёт как картинка и наоборот", () => {
    expect(detectMedia(MP3, "audio")?.ext).toBe("mp3");
    expect(detectMedia(MP3_RAW, "audio")?.ext).toBe("mp3");
    expect(detectMedia(MP3, "image")).toBeNull();
    expect(detectMedia(PNG, "audio")).toBeNull();
    expect(detectMedia(Buffer.from("OggS0000"), "audio")?.mime).toBe("audio/ogg");
    expect(detectMedia(Buffer.from("<svg onload=alert(1)>"), "audio")).toBeNull();
  });
});

describe("звук в медиа", () => {
  useTestDb();
  it("загрузка, отдача целиком и по частям (Range)", async () => {
    await expect(saveUpload(MP3, "call.mp3")).rejects.toThrow("Нужна картинка");
    const m = await saveUpload(MP3, "call.mp3", "audio");
    expect(m.url).toMatch(/^\/media\/[0-9a-f]{32}\.mp3$/);
    const file = m.url.replace("/media/", "");
    const get = (range?: string) => GET(new Request(`http://x${m.url}`, { headers: range ? { range } : {} }), { params: Promise.resolve({ file }) });

    const full = await get();
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("audio/mpeg");
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect((await full.arrayBuffer()).byteLength).toBe(1000);

    const part = await get("bytes=0-99");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 0-99/1000");
    expect((await part.arrayBuffer()).byteLength).toBe(100);

    const tail = await get("bytes=-10");
    expect(tail.headers.get("content-range")).toBe("bytes 990-999/1000");
    expect((await get("bytes=5000-")).status).toBe(416);
  });
});
