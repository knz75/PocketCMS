import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { getBlock, installBlocks, saveDeclarativeBlock, setBlockStatus } from "@/core/registry";
import { getRecord, saveRecord } from "@/core/declarative/records";
import { declarativeServer } from "@/core/declarative/server";
import { sql } from "@/core/db/pg";
import { setSetting } from "@/core/db/settings";
import { useTestDb } from "./db";

vi.mock("@/core/llm", () => ({ structured: async () => ({}), llmEnabled: async () => false }));

const { schedule, cancelJob, runDueJobs, tick, pendingJobs } = await import("@/core/scheduler");
const { registerCoreTasks } = await import("@/core/scheduler/tasks");
const { listRevisions } = await import("@/core/revisions");
const { revisionItems, restoreRevision, getRevision } = await import("@/core/revisions/restore");
const { collect, deliver, saveRule } = await import("@/core/notify/rules");
const channels = await import("@/core/notify/channels");

const news: BlockSpec = {
  format: 1, id: "news", title: "Новости", version: "1.0.0", item: { name: "Новость", plural: "Новости" },
  fields: [
    { key: "title", label: "Заголовок", type: "text", required: true },
    { key: "text", label: "Текст", type: "textarea" },
  ],
  title_field: "title",
  site: { path: "news", title: "Новости" },
};

const sent: unknown[] = [];
channels.senders.email = async (m) => void sent.push(m);

describe("планировщик", () => {
  useTestDb();
  let id: string;
  beforeAll(async () => {
    await saveDeclarativeBlock(specToManifest(news), news);
    await setBlockStatus("news", "active");
    registerCoreTasks();
  });
  beforeEach(async () => {
    await sql()`delete from jobs`;
    const r = await saveRecord(news, { data: { title: "Скоро открытие" }, status: "draft" });
    if (!r.ok) throw new Error("save");
    id = r.id;
  });

  it("публикует и снимает запись в срок", async () => {
    await schedule("record.publish", new Date(Date.now() - 1000), { block: "news", id }, `rec:news:${id}:record.publish`);
    await schedule("record.unpublish", new Date(Date.now() + 3600_000), { block: "news", id }, `rec:news:${id}:record.unpublish`);
    expect(await runDueJobs()).toEqual({ done: 1, failed: 0 });
    expect((await getRecord(news, id))!.status).toBe("published");
    // Снятие ещё не наступило.
    expect((await pendingJobs(`rec:news:${id}:`)).map((j) => j.kind)).toEqual(["record.unpublish"]);
    await sql()`update jobs set run_at = now() - interval '1 minute' where status = 'pending'`;
    await runDueJobs();
    expect((await getRecord(news, id))!.status).toBe("draft");
  });

  it("новая дата заменяет прежнюю, отмена убирает задание", async () => {
    const key = `rec:news:${id}:record.publish`;
    await schedule("record.publish", new Date(Date.now() + 3600_000), { block: "news", id }, key);
    await schedule("record.publish", new Date(Date.now() + 7200_000), { block: "news", id }, key);
    expect(await pendingJobs(`rec:news:${id}:`)).toHaveLength(1);
    expect(await cancelJob(key)).toBe(true);
    expect(await pendingJobs(`rec:news:${id}:`)).toHaveLength(0);
  });

  it("неизвестное задание и удалённая запись - ошибка без повторов", async () => {
    await schedule("nope", new Date(Date.now() - 1000));
    await schedule("record.publish", new Date(Date.now() - 1000), { block: "news", id: "00000000-0000-0000-0000-000000000000" });
    expect(await runDueJobs()).toEqual({ done: 0, failed: 2 });
    const rows = await sql()`select status, error from jobs order by id`;
    expect(rows.map((r) => [r.status, r.error])).toEqual([["failed", "Неизвестное задание"], ["failed", "Запись удалена"]]);
  });

  it("расписание из формы записи: проверка дат", async () => {
    const act = declarativeServer(news).actions!;
    const bad = (await act.schedule_set({ id, publish_at: "2001-01-01T10:00:00Z" })) as { ok: boolean; errors: { field: string }[] };
    expect(bad.ok).toBe(false);
    expect(bad.errors.map((e) => e.field)).toEqual(["publish_at"]);
    const at = new Date(Date.now() + 86400_000).toISOString();
    expect(await act.schedule_set({ id, publish_at: at, unpublish_at: null })).toEqual({ ok: true });
    const got = (await act.schedule_get({ id })) as { publish_at: string; unpublish_at: string | null };
    expect(new Date(got.publish_at).toISOString()).toBe(at);
    expect(got.unpublish_at).toBeNull();
    // Удаление записи отменяет её задания.
    await act.delete({ id });
    expect(await pendingJobs(`rec:news:${id}:`)).toHaveLength(0);
  });

  it("такт: периодическая работа не повторяется раньше срока", async () => {
    await sql()`delete from task_runs`;
    const a = await tick();
    expect(a.periodic).toEqual(expect.arrayContaining(["rules", "reminders", "mail", "backup", "cleanup"]));
    const b = await tick();
    expect(b.periodic).toEqual([]);
    // Сервер «проспал» час: при следующем такте наверстает.
    await sql()`update task_runs set last_run = now() - interval '2 hours'`;
    expect((await tick()).periodic).toEqual(expect.arrayContaining(["rules", "mail", "backup"]));
  });

  it("адрес такта: без установки 404, частые вызовы пропускаются", async () => {
    const { GET } = await import("@/app/api/system/tick/route");
    expect((await GET()).status).toBe(404);
    await setSetting("install_done", true);
    const r1 = await (await GET()).json();
    expect(r1.ok).toBe(true);
    expect(r1.skipped).toBeUndefined();
    expect((await (await GET()).json()).skipped).toBe(true);
  });

  it("правило с задержкой: письмо уходит не сразу", async () => {
    await channels.saveEmail({ host: "smtp.example.com", port: 587, user: "me@example.com", password: "x", from: "me@example.com" });
    const r = await saveRule({ block_id: "news", event: "created", channel: "email", target: "boss@example.com", params: { delay: 4320 } });
    expect(r.ok).toBe(true);
    await sql()`update rules_cursor set last_id = (select coalesce(max(id), 0) from events)`.catch(() => {});
    await collect();
    await saveRecord(news, { data: { title: "Через 3 дня" } });
    await collect();
    await deliver();
    expect(sent).toHaveLength(0);
    const [n] = await sql()`select status, next_at > now() + interval '71 hours' as later from notifications order by id desc limit 1`;
    expect(n).toEqual({ status: "pending", later: true });
    await sql()`update notifications set next_at = now()`;
    await deliver();
    expect(sent).toHaveLength(1);
  });
});

describe("версии с откатом", () => {
  useTestDb();
  beforeAll(async () => {
    await installBlocks(["pages", "theme"]);
    await saveDeclarativeBlock(specToManifest(news), news);
    await setBlockStatus("news", "active");
  });

  it("запись: прежнее состояние сохраняется, «Вернуть» возвращает и само попадает в историю", async () => {
    const r = await saveRecord(news, { data: { title: "Первый", text: "раз" } });
    if (!r.ok) throw new Error("save");
    await saveRecord(news, { id: r.id, data: { title: "Второй", text: "раз" } });
    // То же самое ещё раз - новой версии нет.
    await saveRecord(news, { id: r.id, data: { title: "Второй", text: "раз" } });
    const items = await revisionItems("record", r.id, news);
    expect(items).toHaveLength(1);
    expect(items[0].changed).toEqual(["Заголовок"]);
    await restoreRevision((await getRevision(items[0].id))!, { spec: news });
    expect((await getRecord(news, r.id))!.data.title).toBe("Первый");
    expect((await listRevisions("record", r.id)).map((x) => (x.data.data as { title: string }).title)).toEqual(["Второй", "Первый"]);
  });

  it("хранятся последние 20", async () => {
    const r = await saveRecord(news, { data: { title: "v0" } });
    if (!r.ok) throw new Error("save");
    for (let i = 1; i <= 25; i++) await saveRecord(news, { id: r.id, data: { title: `v${i}` } });
    const list = await listRevisions("record", r.id);
    expect(list).toHaveLength(20);
    expect((list[0].data.data as { title: string }).title).toBe("v24");
  });

  it("страница", async () => {
    const pages = (await import("@/blocks/pages/server")).default;
    const a = (await pages.apply!({ draft: { title: "О нас", slug: "o-nas", body: "старый текст", sections: [] } })) as { ok: boolean; id: string };
    await pages.apply!({ draft: { id: a.id, title: "О нас", slug: "o-nas", body: "новый текст", sections: [] } });
    const items = await revisionItems("page", a.id, null);
    expect(items[0].changed).toEqual(["Текст"]);
    await restoreRevision((await getRevision(items[0].id))!, { pagesApply: pages.apply as never });
    const [p] = await sql()`select body from pages where id = ${a.id}`;
    expect(p.body).toBe("старый текст");
  });

  it("оформление", async () => {
    const theme = (await import("@/blocks/theme/server")).default;
    const save = theme.actions!.save;
    await save({ theme: "clean", tokens: {}, footer: "Первый подвал" });
    await save({ theme: "clean", tokens: {}, footer: "Второй подвал" });
    const items = await revisionItems("theme", "theme", null);
    expect(items.length).toBeGreaterThan(0);
    await restoreRevision((await getRevision(items[0].id))!, { themeSave: save as never });
    expect(((await getBlock("theme"))!.config as { footer: string }).footer).toBe("Первый подвал");
  });

  it("описание блока: возврат с новым номером версии", async () => {
    await saveDeclarativeBlock(specToManifest({ ...news, version: "1.1.0", fields: [...news.fields, { key: "date", label: "Дата", type: "date" }] }), {
      ...news,
      version: "1.1.0",
      fields: [...news.fields, { key: "date", label: "Дата", type: "date" }],
    });
    const items = await revisionItems("block", "news", null);
    expect(items[0].changed).toEqual(["Поля"]);
    await restoreRevision((await getRevision(items[0].id))!, {});
    const spec = (await getBlock("news"))!.spec as BlockSpec;
    expect(spec.version).toBe("1.2.0");
    expect(spec.fields.map((f) => f.key)).toEqual(["title", "text"]);
  });
});
