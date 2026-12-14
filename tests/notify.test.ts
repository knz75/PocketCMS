import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { saveDeclarativeBlock } from "@/core/registry";
import { deleteRecord, saveRecord, submitForm } from "@/core/declarative/records";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

// Ключ шифрования - только для теста; рабочая папка data/ не трогается.
process.env.SECRETS_KEY = crypto.randomBytes(32).toString("base64");

const channelsRules = await import("@/core/notify/rules");
const { cleanRule, collect, deliver, renderMessage, saveRule, PER_HOUR } = channelsRules;
const channels = await import("@/core/notify/channels");

const clients: BlockSpec = {
  format: 1, id: "clients", title: "Клиенты", version: "1.0.0", item: { name: "Клиент", plural: "Клиенты" },
  fields: [{ key: "name", label: "Имя", type: "text", required: true }], title_field: "name",
};
const requests: BlockSpec = {
  format: 1, id: "requests", title: "Заявки", version: "1.0.0", item: { name: "Заявка", plural: "Заявки" },
  fields: [
    { key: "name", label: "Имя", type: "text", required: true },
    { key: "phone", label: "Телефон", type: "phone", required: true, public: false },
    { key: "client", label: "Клиент", type: "ref", ref: "clients" },
    { key: "urgent", label: "Срочно", type: "checkbox" },
    { key: "price", label: "Цена", type: "number", suffix: "zł" },
  ],
  title_field: "name",
  statuses: [{ key: "new", label: "Новая" }, { key: "done", label: "Готово" }],
  form: { title: "Заявка", fields: ["name", "phone", "urgent"] },
};

const realTelegram = channels.senders.telegram;
const realEmail = channels.senders.email;
const sent: { channel: string; target: string; subject: string; body: string }[] = [];
let failWith: Error | null = null;
const stubTelegram = async (m: { channel: string; target: string; subject: string; body: string }) => {
  if (failWith) throw failWith;
  sent.push(m);
};
channels.senders.telegram = stubTelegram;
channels.senders.email = async (m) => {
  sent.push(m);
};

const rows = () => sql()`select status, attempts, error, subject, body, target from notifications order by id`;

describe("уведомления", () => {
  useTestDb();
  beforeAll(async () => {
    for (const b of [clients, requests]) await saveDeclarativeBlock(specToManifest(b), b);
  });
  beforeEach(async () => {
    sent.length = 0;
    failWith = null;
    await sql()`delete from notifications`;
    await sql()`delete from rules`;
    await collect(); // пропустить события прошлых тестов
  });

  it("проверка правила", async () => {
    const bad = await cleanRule({ block_id: "clients", event: "created_site", channel: "telegram", target: "абв" });
    expect(bad.ok ? [] : bad.errors.map((e) => e.message)).toEqual(["У блока «Клиенты» нет формы для посетителей", "Выберите чат Telegram"]);
    const st = await cleanRule({ block_id: "clients", event: "status_changed", channel: "email", target: "a@b.pl, плохой" });
    expect(st.ok ? [] : st.errors.map((e) => e.field)).toEqual(["event", "target"]);
    const ghost = await cleanRule({ block_id: "ghost", event: "created", channel: "telegram", target: "123" });
    expect(ghost.ok).toBe(false);
    const ok = await cleanRule({ block_id: "requests", event: "status_changed", stage: "done", channel: "email", target: "a@b.pl; c@d.pl" });
    expect(ok).toMatchObject({ ok: true, rule: { target: "a@b.pl, c@d.pl", title: "Заявки: смена статуса на «Готово»" } });
    expect((await saveRule({ block_id: "requests", event: "created", channel: "telegram", target: "5" })).ok).toBe(true);
    const dup = await saveRule({ block_id: "requests", event: "created", channel: "telegram", target: "5" });
    expect(dup.ok ? "" : dup.errors[0].message).toBe("Такое правило уже есть");
    expect((await saveRule({ block_id: "requests", event: "created", channel: "telegram", target: "6" })).ok).toBe(true);
  });

  it("заявка с сайта -> сообщение; запись из админки по правилу «с сайта» не сообщается", async () => {
    await saveRule({ block_id: "requests", event: "created_site", channel: "telegram", target: "123456" });
    const c = await saveRecord(clients, { data: { name: "Пётр" } });
    if (!c.ok) throw new Error();
    await saveRecord(requests, { data: { name: "Из админки", phone: "+48 111 222 333" } });
    const r = await submitForm(requests, { name: "Анна", phone: "+48 500 600 700", urgent: true, _consent: true });
    if (!r.ok) throw new Error();
    expect(await collect()).toBe(1);
    expect(await deliver()).toEqual({ sent: 1, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].target).toBe("123456");
    expect(sent[0].body).toBe("🆕 Заявки - новая запись с сайта\nАнна\n\nТелефон: +48 500 600 700\nСрочно: да\nСтатус: Новая");
    expect((await rows())[0].status).toBe("sent");
    // повторный проход ничего не дублирует
    expect(await collect()).toBe(0);
    expect(await deliver()).toEqual({ sent: 0, failed: 0 });
  });

  it("смена статуса: только на выбранный статус; шаблон с полями и связью", async () => {
    await saveRule({ block_id: "requests", event: "status_changed", stage: "done", channel: "email", target: "boss@firma.pl", template: "Готово: {title} ({client}), {price}, тел. {phone}" });
    const c = await saveRecord(clients, { data: { name: "Пётр" } });
    if (!c.ok) throw new Error();
    const r = await saveRecord(requests, { data: { name: "Ремонт", phone: "+48 500 600 700", client: c.id, price: 1200 } });
    if (!r.ok) throw new Error();
    await saveRecord(requests, { id: r.id, data: { name: "Ремонт", phone: "+48 500 600 700", client: c.id, price: 1200 }, stage: "done" });
    await collect();
    await deliver();
    expect(sent.map((m) => ({ ...m, body: m.body.replace(/\s/g, " ") }))).toEqual([
      { channel: "email", target: "boss@firma.pl", subject: "Заявки: статус: Новая → Готово - Ремонт", body: "Готово: Ремонт (Пётр), 1 200 zł, тел. +48 500 600 700" },
    ]);
  });

  it("выключенное правило, правило новее события и удалённая запись - без сообщений", async () => {
    const r = await submitForm(requests, { name: "Ранняя", phone: "+48 500 600 700", _consent: true });
    if (!r.ok) throw new Error();
    await new Promise((res) => setTimeout(res, 20));
    await saveRule({ block_id: "requests", event: "created_site", channel: "telegram", target: "1", enabled: true });
    await saveRule({ block_id: "requests", event: "created", channel: "telegram", target: "2", enabled: false });
    const gone = await submitForm(requests, { name: "Удалят", phone: "+48 500 600 700", _consent: true });
    if (!gone.ok) throw new Error();
    await deleteRecord(requests, gone.id);
    expect(await collect()).toBe(0);
  });

  it("сбой отправки: повторы с паузой, после 5 попыток - «не отправлено»; ошибка Telegram понятная", async () => {
    await saveRule({ block_id: "requests", event: "created", channel: "telegram", target: "1" });
    await saveRecord(requests, { data: { name: "X", phone: "+48 500 600 700" } });
    await collect();
    failWith = new Error("секретный адрес https://api.telegram.org/bot123:ABC/sendMessage");
    await deliver();
    let [n] = await rows();
    expect(n).toMatchObject({ status: "pending", attempts: 1, error: "Не удалось отправить" }); // текст ошибки с токеном не попадает в журнал
    expect(await deliver()).toEqual({ sent: 0, failed: 0 }); // пауза ещё не прошла
    for (let i = 0; i < 4; i++) {
      await sql()`update notifications set next_at = now()`;
      await deliver();
    }
    [n] = await rows();
    expect(n).toMatchObject({ status: "failed", attempts: 5 });
  });

  it(`не больше ${PER_HOUR} сообщений по правилу за час`, async () => {
    await saveRule({ block_id: "requests", event: "created", channel: "telegram", target: "1" });
    for (let i = 0; i < PER_HOUR + 2; i++) await saveRecord(requests, { data: { name: `Спам ${i}`, phone: "+48 500 600 700" } });
    await collect();
    const st = (await rows()).map((r) => r.status);
    expect(st.filter((s) => s === "pending")).toHaveLength(PER_HOUR);
    expect(st.filter((s) => s === "skipped")).toHaveLength(2);
  });

  it("правило удаляется вместе с блоком", async () => {
    const tmp: BlockSpec = { ...clients, id: "tmp", title: "Врем" };
    await saveDeclarativeBlock(specToManifest(tmp), tmp);
    await saveRule({ block_id: "tmp", event: "created", channel: "telegram", target: "1" });
    const { removeDeclarativeBlock } = await import("@/core/registry");
    await removeDeclarativeBlock("tmp");
    expect(await sql()`select id from rules where block_id = 'tmp'`).toHaveLength(0);
  });

  it("сообщение по умолчанию включает скрытые поля (оно владельцу), картинок и пустых полей нет", async () => {
    const m = await renderMessage(requests, { id: "x", data: { name: "Анна", phone: "+48 1", urgent: false, price: null }, slug: "a", status: "draft", stage: "new", sort: 0, created_at: "", updated_at: "" }, { event: "created", template: null }, {});
    expect(m.body).toBe("🆕 Заявки - новая запись\nАнна\n\nТелефон: +48 1\nСрочно: нет\nСтатус: Новая");
  });

  it("владелец настраивал уведомления по-английски - служебные слова в сообщении английские", async () => {
    const { setSetting } = await import("@/core/db/settings");
    await setSetting("notify_lang", "en");
    const m = await renderMessage(requests, { id: "x", data: { name: "Анна", phone: "+48 1", urgent: true }, slug: "a", status: "draft", stage: "new", sort: 0, created_at: "", updated_at: "" }, { event: "created", template: null }, { source: "site" });
    await setSetting("notify_lang", "ru");
    expect(m.body).toBe("🆕 Заявки - new record from the site\nАнна\n\nТелефон: +48 1\nСрочно: yes\nStatus: Новая");
  });
});

describe("Telegram (поддельный сервер)", () => {
  useTestDb();
  let server: http.Server;
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      let b = "";
      for await (const c of req) b += c;
      const path = req.url!.replace(/\/bot[^/]+/, "/bot<token>");
      calls.push({ path, body: b ? JSON.parse(b) : {} });
      const token = /\/bot([^/]+)/.exec(req.url!)?.[1];
      const ok = (result: unknown) => res.end(JSON.stringify({ ok: true, result }));
      if (token !== "123456789:AAFgoodgoodgoodgoodgoodgoodgoodgood") return res.end(JSON.stringify({ ok: false, error_code: 401, description: "Unauthorized" }));
      if (req.url!.endsWith("/getMe")) return ok({ username: "my_cms_bot" });
      if (req.url!.endsWith("/getUpdates")) return ok([{ message: { chat: { id: 42, first_name: "Иван", type: "private" } } }, { my_chat_member: { chat: { id: -1001, title: "Сервис", type: "group" } } }]);
      if (req.url!.endsWith("/sendMessage")) return (calls.at(-1)!.body.chat_id === "999" ? res.end(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: chat not found" })) : ok({}));
      res.end("{}");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    delete process.env.TELEGRAM_API_BASE;
    server.close();
  });

  it("подключение, поиск чатов, пробное сообщение, понятные ошибки", async () => {
    channels.senders.telegram = realTelegram; // здесь - настоящая отправка, но в поддельный Telegram
    expect((await channels.saveTelegram("плохой", null)).error).toContain("не похоже на токен");
    expect((await channels.saveTelegram("123456789:AAFbadbadbadbadbadbadbadbadbadbad", null)).error).toContain("не принял токен");
    expect(await channels.saveTelegram("123456789:AAFgoodgoodgoodgoodgoodgoodgoodgood", "42")).toEqual({ ok: true, bot: "my_cms_bot" });
    const info = await channels.channelsInfo();
    expect(info.telegram).toEqual({ connected: true, bot: "my_cms_bot", chat: "42" });
    expect(JSON.stringify(info)).not.toContain("AAFgood"); // токен в админку не уходит
    expect(await channels.findTelegramChats()).toEqual({ ok: true, chats: [{ id: "42", name: "Иван" }, { id: "-1001", name: "Сервис" }] });
    expect((await channels.saveTelegram(null, "плохой чат")).error).toContain("id чата");
    expect(await channels.sendTest("telegram", "42")).toEqual({ ok: true });
    expect(calls.at(-1)).toMatchObject({ path: "/bot<token>/sendMessage", body: { chat_id: "42", disable_web_page_preview: true } });
    expect((await channels.sendTest("telegram", "999")).error).toContain("Чат не найден");
    await channels.removeTelegram();
    expect((await channels.sendTest("telegram", "42")).error).toBe("Telegram не подключён");
  });
});

describe("почта (поддельный SMTP-сервер)", () => {
  useTestDb();
  let server: import("node:net").Server;
  let port = 0;
  const mails: { from: string; to: string[]; data: string; auth: string }[] = [];
  beforeAll(async () => {
    const net = await import("node:net");
    server = net.createServer((sock) => {
      let cur = { from: "", to: [] as string[], data: "", auth: "" };
      let inData = false;
      let buf = "";
      sock.write("220 test ESMTP\r\n");
      sock.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        let i: number;
        while ((i = buf.indexOf("\r\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (inData) {
            if (line === ".") {
              inData = false;
              mails.push(cur);
              cur = { from: "", to: [], data: "", auth: cur.auth };
              sock.write("250 OK\r\n");
            } else cur.data += line + "\n";
            continue;
          }
          const cmd = line.slice(0, 4).toUpperCase();
          if (cmd === "EHLO") sock.write("250-test\r\n250 AUTH PLAIN\r\n");
          else if (cmd === "AUTH") {
            const creds = Buffer.from(line.split(" ")[2] ?? "", "base64").toString("utf8").split("\0");
            cur.auth = creds[1];
            sock.write(creds[2] === "right-pass" ? "235 OK\r\n" : "535 Authentication failed\r\n");
          } else if (cmd === "MAIL") {
            cur.from = line;
            sock.write("250 OK\r\n");
          } else if (cmd === "RCPT") {
            cur.to.push(line);
            sock.write("250 OK\r\n");
          } else if (cmd === "DATA") {
            inData = true;
            sock.write("354 go\r\n");
          } else if (cmd === "QUIT") {
            sock.write("221 bye\r\n");
            sock.end();
          } else sock.write("250 OK\r\n");
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => server.close());

  it("проверка настроек, письмо уходит, неверный пароль - понятная ошибка", async () => {
    channels.senders.email = realEmail; // настоящая отправка, но в поддельный почтовый сервер
    expect((await channels.saveEmail({ host: "http://smtp.x", port: 587, user: "a", password: "p", from: "a@b.pl" })).error).toContain("без http");
    expect((await channels.saveEmail({ host: "localhost", port: port, user: "me", from: "a@b.pl" })).error).toContain("пароль");
    expect(await channels.saveEmail({ host: "localhost", port, user: "me@firma.pl", password: "wrong-pass", from: "site@firma.pl" })).toEqual({ ok: true });
    expect((await channels.sendTest("email", "boss@firma.pl")).error).toContain("логин или пароль");
    expect(await channels.saveEmail({ host: "localhost", port, user: "me@firma.pl", password: "right-pass", from: "site@firma.pl" })).toEqual({ ok: true });
    expect(await channels.sendTest("email", "boss@firma.pl")).toEqual({ ok: true });
    const m = mails.at(-1)!;
    expect(m.auth).toBe("me@firma.pl");
    expect(m.from).toContain("site@firma.pl");
    expect(m.to.join()).toContain("boss@firma.pl");
    expect(m.data).toContain("Subject:");
    expect(JSON.stringify(await channels.channelsInfo())).not.toContain("right-pass");
  });
});

describe("напоминания по времени", () => {
  useTestDb();
  const visits: BlockSpec = {
    format: 1, id: "visits", title: "Записи на ремонт", version: "1.0.0", item: { name: "Запись", plural: "Записи" },
    fields: [{ key: "name", label: "Клиент", type: "text", required: true }, { key: "day", label: "Дата визита", type: "date" }],
    title_field: "name",
    statuses: [{ key: "new", label: "Новая" }, { key: "ready", label: "Готов" }],
  };
  const { remind } = channelsRules;
  beforeAll(async () => {
    await saveDeclarativeBlock(specToManifest(visits), visits);
  });
  beforeEach(() => {
    sent.length = 0;
    failWith = null;
    channels.senders.telegram = stubTelegram;
  });

  it("за день до даты: сообщение один раз; старые даты и далёкие - нет; правило проверяется", async () => {
    const bad = await saveRule({ block_id: "visits", event: "date", field: "nope", days: -1, channel: "telegram", target: "1" });
    expect(bad.ok ? [] : bad.errors.map((e) => e.field)).toEqual(["field"]);
    const r = await saveRule({ block_id: "visits", event: "date", field: "day", days: -1, channel: "telegram", target: "1" });
    expect(r.ok).toBe(true);
    // правило создано «вчера», чтобы не отсекались записи на сегодняшний день
    await sql()`update rules set created_at = now() - interval '2 days'`;
    const now = new Date(2027, 2, 10, 9, 0); // 10.03.2027, 9:00
    for (const [name, day] of [["Завтра", "2027-03-11"], ["Через неделю", "2027-03-17"], ["Давно", "2027-02-01"], ["Без даты", null]] as const) {
      await saveRecord(visits, { data: { name, day } });
    }
    expect(await remind(new Date(2027, 2, 10, 7, 0))).toBe(0); // до 8 утра - ещё рано
    expect(await remind(now)).toBe(1);
    expect(await remind(now)).toBe(0); // повторно - нет
    await deliver();
    expect(sent.map((m) => m.body.split("\n")[0])).toEqual(["⏰ Записи на ремонт - напоминание: дата визита 11.03.2027"]);
    const [rule] = await sql()`select title from rules where event = 'date'`;
    expect(rule.title).toBe("Записи на ремонт: напомнить за 1 дн. до «Дата визита»");
  });

  it("долго в статусе: сообщение один раз за каждое попадание в статус", async () => {
    await saveRule({ block_id: "visits", event: "stage_age", stage: "ready", days: 3, channel: "telegram", target: "1" });
    const a = await saveRecord(visits, { data: { name: "Забыли забрать" } });
    if (!a.ok) throw new Error();
    const { setRecordStage } = await import("@/core/declarative/records");
    await setRecordStage(visits, a.id, "ready");
    expect(await remind()).toBe(0); // только что
    await sql()`update block_records set stage_at = now() - interval '4 days' where id = ${a.id}`;
    expect(await remind()).toBe(1);
    expect(await remind()).toBe(0);
    // снова попала в этот статус - снова через 3 дня
    await setRecordStage(visits, a.id, "new");
    await setRecordStage(visits, a.id, "ready");
    await sql()`update block_records set stage_at = now() - interval '5 days' where id = ${a.id}`;
    expect(await remind()).toBe(1);
    await deliver();
    expect(sent.at(-1)!.body.split("\n")[0]).toBe("⏰ Записи на ремонт - 3 дн. в статусе «Готов»");
  });
});
