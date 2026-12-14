import { beforeAll, describe, expect, it, vi } from "vitest";

// Вход ставит cookie через next/headers - в тестах cookie некуда ставить.
vi.mock("next/headers", () => ({ cookies: async () => ({ set() {}, get() {}, delete() {} }) }));
import { cleanSections } from "@/core/sections";
import { canUseBlock, createUser, signIn, type AuthUser } from "@/core/auth";
import { addUser, deleteUser, listUsers, updateUser } from "@/core/auth/users";
import { saveDeclarativeBlock } from "@/core/registry";
import { specToManifest } from "@/core/declarative/spec";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";
import { exampleBlock as ex } from "./fixtures";
const exampleBlock = ex("works");

describe("секции страницы", () => {
  const ok = (raw: unknown[]) => cleanSections(raw, ["works", "requests"], ["requests"]);
  it("правильные секции проходят, лишнее отбрасывается", () => {
    const r = ok([
      { type: "hero", title: "Ремонт квартир", text: "Под ключ", button_label: "Заявка", button_href: "/zayavka", evil: "<script>" },
      { type: "records", title: "Наши работы", block: "works", limit: 100 },
      { type: "form", block: "requests" },
      { type: "button", title: "Позвоните", button_label: "Позвонить", button_href: "tel:+48 500 600 700" },
      { type: "text", text: "Работаем с 2010 года" },
    ]);
    expect(r.errors).toEqual([]);
    expect(r.sections[0]).toEqual({ type: "hero", title: "Ремонт квартир", text: "Под ключ", button_label: "Заявка", button_href: "/zayavka" });
    expect(r.sections[1].limit).toBe(24);
  });
  it("ошибки: неизвестный вид, чужой блок, блок без формы, плохая ссылка, пустой баннер", () => {
    const m = ok([
      { type: "video" },
      { type: "records", block: "ghosts" },
      { type: "form", block: "works" },
      { type: "button", button_label: "Жми", button_href: "javascript:alert(1)" },
      { type: "hero" },
      { type: "text" },
    ]).errors.map((e) => e.message);
    expect(m).toEqual([
      "Секция 1: неизвестный вид",
      "Секция 2 «Записи раздела»: выберите раздел",
      "Секция 3 «Форма»: выберите раздел с формой для посетителей",
      "Секция 4 «Призыв с кнопкой»: у кнопки нужны надпись и куда она ведёт",
      "Секция 5 «Баннер»: нужен заголовок",
      "Секция 6 «Текст»: пустой текст",
    ]);
  });
  it("не больше 30 секций", () => {
    expect(ok(Array.from({ length: 31 }, () => ({ type: "text", text: "x" }))).errors[0].message).toContain("Не больше 30");
  });
});

describe("роли", () => {
  const u = (role: AuthUser["role"], blocks: string[] | null = null): AuthUser => ({ id: "1", email: "a@b.c", role, blocks });
  it("владелец - всё, редактор - пишет в разрешённых, наблюдатель - только читает", () => {
    expect(canUseBlock(u("admin", ["x"]), "orders", true)).toBe(true);
    expect(canUseBlock(u("editor"), "orders", true)).toBe(true);
    expect(canUseBlock(u("editor", ["clients"]), "orders", false)).toBe(false);
    expect(canUseBlock(u("editor", ["orders"]), "orders", true)).toBe(true);
    expect(canUseBlock(u("viewer"), "orders", false)).toBe(true);
    expect(canUseBlock(u("viewer"), "orders", true)).toBe(false);
    expect(canUseBlock({ ...u("editor"), role: "hacker" as never }, "orders", false)).toBe(false);
  });
});

describe("пользователи в базе", () => {
  useTestDb();
  let owner: string;
  beforeAll(async () => {
    owner = (await createUser("owner@site.pl", "owner-password-1")).id;
    await saveDeclarativeBlock(specToManifest(exampleBlock), exampleBlock);
  });

  it("добавить редактора с доступом к одному блоку и войти им", async () => {
    const r = await addUser({ email: "Ed@Site.pl", password: "editor-pass-1", role: "editor", blocks: [exampleBlock.id, "ghost"] });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.user).toMatchObject({ email: "ed@site.pl", role: "editor", blocks: [exampleBlock.id] });
    const s = await signIn("ed@site.pl", "editor-pass-1");
    expect(s?.role).toBe("editor");
  });

  it("ошибки при добавлении", async () => {
    const r = await addUser({ email: "плохой", password: "123", role: "god" });
    expect(r.ok ? [] : r.errors.map((e) => e.field)).toEqual(["email", "password", "role"]);
    const d = await addUser({ email: "ed@site.pl", password: "editor-pass-1" });
    expect(d.ok ? "" : d.errors[0].message).toBe("Такой пользователь уже есть");
  });

  it("смена прав закрывает входы человека; себя разжаловать и удалить нельзя", async () => {
    const ed = (await listUsers()).find((x) => x.email === "ed@site.pl")!;
    await signIn("ed@site.pl", "editor-pass-1");
    expect((await sql()`select count(*)::int n from sessions where user_id = ${ed.id}`)[0].n).toBeGreaterThan(0);
    expect(await updateUser(owner, { id: ed.id, role: "viewer", blocks: null })).toEqual({ ok: true });
    expect((await sql()`select count(*)::int n from sessions where user_id = ${ed.id}`)[0].n).toBe(0);
    expect((await listUsers()).find((x) => x.id === ed.id)).toMatchObject({ role: "viewer", blocks: null });
    expect((await updateUser(owner, { id: owner, role: "editor" })).error).toContain("Свою роль владельца");
    expect((await deleteUser(owner, owner)).error).toBe("Себя удалить нельзя");
  });

  it("последнего владельца не удалить; пароль меняется", async () => {
    const other = await addUser({ email: "boss2@site.pl", password: "boss2-password", role: "admin" });
    if (!other.ok) throw new Error();
    // второй владелец пытается удалить первого - можно, их двое; а последнего - нельзя
    expect(await deleteUser(other.user.id, owner)).toEqual({ ok: true });
    expect((await deleteUser("someone-else", other.user.id)).error).toBe("Это последний владелец");
    expect((await updateUser(other.user.id, { id: other.user.id, password: "short" })).error).toContain("не короче");
    expect(await updateUser(other.user.id, { id: other.user.id, password: "new-long-password" })).toEqual({ ok: true });
    expect(await signIn("boss2@site.pl", "new-long-password")).toBeTruthy();
  });
});

describe("страница с секциями", () => {
  useTestDb();
  it("блок «Страницы» сохраняет и проверяет секции", async () => {
    await saveDeclarativeBlock(specToManifest(exampleBlock), exampleBlock);
    const pages = (await import("@/blocks/pages/server")).default;
    const bad = await pages.apply!({ draft: { title: "Главная", slug: "glavnaya", is_home: true, sections: [{ type: "records", block: "ghosts" }] } });
    expect(bad.ok).toBe(false);
    const r = await pages.apply!({
      draft: { title: "Главная", slug: "glavnaya", is_home: true, sections: [{ type: "hero", title: "Привет" }, { type: "records", block: exampleBlock.id, limit: 3 }] },
    });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const [p] = await sql()`select sections, is_home from pages where id = ${r.id}`;
    expect(p).toEqual({ is_home: true, sections: [{ type: "hero", title: "Привет" }, { type: "records", block: exampleBlock.id, limit: 3 }] });
  });
});
