import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// React cache в тестах: запоминает по аргументам, сбрасывается перед каждым тестом (как новый запрос).
const caches: Map<string, unknown>[] = [];
vi.mock("react", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    cache: <A extends unknown[], R>(fn: (...a: A) => R) => {
      const m = new Map<string, unknown>();
      caches.push(m);
      return (...a: A) => {
        const k = JSON.stringify(a);
        if (!m.has(k)) m.set(k, fn(...a));
        return m.get(k) as R;
      };
    },
  };
});
const newRequest = () => caches.forEach((m) => m.clear());

vi.mock("next/headers", () => ({ cookies: async () => ({ set() {}, get() {}, delete() {} }), headers: async () => new Headers({ host: "shop.test" }) }));
// ИИ: «переводит», приписывая EN: (сохраняя ключи).
vi.mock("@/core/llm", () => ({
  llmEnabled: async () => true,
  structured: async (o: { messages: { content: string }[] }) => {
    const src = JSON.parse(o.messages[0].content) as Record<string, string>;
    return { ok: true, data: { t: Object.fromEntries(Object.entries(src).map(([k, v]) => [k, "EN: " + v])) } };
  },
}));
const session: { user: import("@/core/auth").AuthUser | null } = { user: null };
vi.mock("@/core/auth", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return { ...real, currentUser: async () => session.user, currentStaff: async () => session.user, currentAdmin: async () => (session.user?.role === "admin" ? session.user : null) };
});

import { useTestDb } from "./db";
import { sql } from "@/core/db/pg";
import { setSetting } from "@/core/db/settings";
import { saveDeclarativeBlock, setBlockStatus } from "@/core/registry";
import { specToManifest, type BlockSpec } from "@/core/declarative/spec";
import { saveRecord } from "@/core/declarative/records";
import { applyTexts, pageTexts, trStatus } from "@/core/translate/texts";

const { createUser } = await import("@/core/auth");
const { hrefIn, localHref, siteLang, splitLang } = await import("@/core/site/lang");
const T = await import("@/core/translate");
const api = await import("@/app/api/translations/route");
const { declarativeServer } = await import("@/core/declarative/server");

const parts: BlockSpec = {
  format: 1,
  id: "parts",
  title: "Запчасти",
  version: "1.0.0",
  item: { name: "Запчасть", plural: "Запчасти" },
  fields: [
    { key: "name", label: "Название", type: "text", required: true },
    { key: "about", label: "Описание", type: "textarea" },
    { key: "state", label: "Состояние", type: "select", options: ["Новая", "Б/у"] },
    { key: "price", label: "Цена", type: "number", suffix: "zł" },
  ],
  title_field: "name",
  site: { path: "czesci", title: "Запчасти", menu: "Запчасти", detail: true },
  form: { title: "Заказать", fields: ["name", "state"] },
};
const hr: BlockSpec = { ...parts, id: "hr", title: "Кадры", site: { path: "kadry", title: "Кадры", detail: true }, form: undefined };

describe("тексты для перевода (без базы)", () => {
  it("страница: пути к текстам, перевод на месте оригинала, устаревшее", () => {
    const page = { title: "Главная", body: "", sections: [{ type: "hero" as const, title: "Ремонт", text: "Быстро", items: [] }, { type: "faq" as const, items: [{ title: "Сколько?", text: "Час" }] }] };
    const texts = pageTexts(page);
    expect(texts.map((x) => x.path)).toEqual(["title", "sections.0.title", "sections.0.text", "sections.1.items.0.title", "sections.1.items.0.text"]);
    const tr = { title: { t: "Home", src: "Главная" }, "sections.1.items.0.text": { t: "An hour", src: "Полчаса" } };
    const out = applyTexts(page, texts, tr);
    expect(out.title).toBe("Home");
    expect(out.sections[1].items[0].text).toBe("An hour");
    expect(page.title).toBe("Главная"); // оригинал не тронут
    expect(trStatus(texts, tr)).toEqual({ total: 5, done: 2, outdated: 1 });
  });
  it("адреса на другом языке", () => {
    expect(localHref("/kontakty", "en")).toBe("/en/kontakty");
    expect(localHref("/", "en")).toBe("/en");
    expect(localHref("/#form", "en")).toBe("/en#form");
    expect(localHref("/files/abc", "en")).toBe("/files/abc");
    expect(localHref("https://x.test/a", "en")).toBe("https://x.test/a");
    expect(localHref("/kontakty", null)).toBe("/kontakty");
    expect(hrefIn("pl", "pl", "czesci/a")).toBe("/czesci/a");
    expect(hrefIn("en", "pl", "")).toBe("/en");
  });
});

describe("переводы сайта", () => {
  useTestDb();
  let owner: import("@/core/auth").AuthUser, seller: import("@/core/auth").AuthUser, viewer: import("@/core/auth").AuthUser;
  let rec: string, hrRec: string;
  beforeAll(async () => {
    await setSetting("install_done", true);
    await setSetting("language", "pl");
    await setSetting("languages", ["en", "pl", "xx"]);
    for (const s of [parts, hr]) {
      await saveDeclarativeBlock(specToManifest(s), s);
      await setBlockStatus(s.id, "active");
    }
    owner = await createUser("owner@x.test", "password-123456");
    seller = await createUser("seller@x.test", "password-123456", "editor", ["parts"]);
    viewer = await createUser("viewer@x.test", "password-123456", "viewer", ["parts"]);
    const r = await saveRecord(parts, { data: { name: "Цепь", about: "Новая цепь для велосипеда", state: "Б/у", price: 50 } });
    const h = await saveRecord(hr, { data: { name: "Иванов", about: "Личное дело" } });
    if (!r.ok || !h.ok) throw new Error("save");
    rec = r.id;
    hrRec = h.id;
  });
  beforeEach(() => {
    newRequest();
    session.user = null;
  });

  it("язык из адреса: /en/... - английский, основной и неизвестный - нет", async () => {
    expect(await splitLang(["en", "czesci"])).toEqual(["czesci"]);
    const L = await siteLang();
    expect([L.lang, L.main, L.extra]).toEqual(["en", "pl", ["en"]]);
    expect(L.t.form_send).not.toBe((await import("@/core/site/i18n")).siteStrings("pl").form_send);
    newRequest();
    expect(await splitLang(["de", "x"])).toEqual(["de", "x"]);
    expect((await siteLang()).lang).toBe("pl");
  });

  it("сотрудник переводит запись; на /en - перевод, на основном - оригинал; варианты выбора - подписи", async () => {
    session.user = seller;
    const post = (b: unknown) => api.POST(new Request("http://x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }));
    const res = await post({ lang: "en", kind: "record", ref: rec, values: { name: "Chain", about: "" } });
    expect(res.status).toBe(200);
    const v = await res.json();
    expect([v.done, v.total]).toEqual([1, 2]);
    // Подписи блока - только владелец.
    expect((await post({ lang: "en", kind: "block", ref: "parts", values: { "site.title": "Parts" } })).status).toBe(404);
    session.user = owner;
    expect((await post({ lang: "en", kind: "block", ref: "parts", values: { "site.title": "Parts", "fields.2.options.1": "Used", "fields.0.label": "Name" } })).status).toBe(200);

    await splitLang(["en"]);
    const spec = await T.trSpec(parts);
    expect(spec.site!.title).toBe("Parts");
    expect(spec.fields[2].options).toEqual(["Новая", "Б/у"]); // в записи и форме - оригинал
    expect(spec.option_labels).toEqual({ state: { "Б/у": "Used" } });
    const [r] = await T.trRecords(spec, [{ id: rec, data: { name: "Цепь", about: "Новая цепь для велосипеда" } }]);
    expect(r.data).toEqual({ name: "Chain", about: "Новая цепь для велосипеда" });
    const route = await declarativeServer(parts).route!(["czesci"]);
    expect(route?.title).toBe("Parts");

    newRequest();
    expect((await T.trSpec(parts)).site!.title).toBe("Запчасти");
    expect((await T.trRecords(parts, [{ id: rec, data: { name: "Цепь" } }]))[0].data.name).toBe("Цепь");
  });

  it("оригинал поменялся - перевод помечен устаревшим, но на сайте остаётся", async () => {
    await saveRecord(parts, { id: rec, data: { name: "Цепь 9 скоростей", about: "Новая цепь для велосипеда", state: "Б/у", price: 50 } });
    session.user = seller;
    const v = await (await api.GET(new Request(`http://x?lang=en&kind=record&ref=${rec}`))).json();
    const name = v.texts.find((x: { path: string }) => x.path === "name");
    expect([name.t, name.outdated, v.outdated]).toEqual(["Chain", true, 1]);
    expect(v.href).toBe("/en/czesci/" + (await sql()`select slug from block_records where id = ${rec}`)[0].slug);
  });

  it("список: сотрудник видит только свой блок; чужая запись и наблюдатель - отказ", async () => {
    session.user = seller;
    const list = (await (await api.GET(new Request("http://x?lang=en"))).json()).items as { kind: string; ref: string; group: string }[];
    expect(list.map((i) => i.kind)).toEqual(["record"]);
    expect(list[0].ref).toBe(rec);
    const post = (b: unknown) => api.POST(new Request("http://x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }));
    expect((await post({ lang: "en", kind: "record", ref: hrRec, values: { name: "X" } })).status).toBe(404);
    // Язык, которого нет на сайте, и основной язык.
    expect((await post({ lang: "de", kind: "record", ref: rec, values: { name: "X" } })).status).toBe(404);
    expect((await post({ lang: "pl", kind: "record", ref: rec, values: { name: "X" } })).status).toBe(404);
    session.user = viewer;
    expect((await post({ lang: "en", kind: "record", ref: rec, values: { name: "X" } })).status).toBe(403);
    session.user = owner;
    const all = (await (await api.GET(new Request("http://x?lang=en"))).json()).items as { kind: string }[];
    // Название сайта ещё не задано - переводить в «Сайте» нечего, его в списке нет.
    expect(all.map((i) => i.kind)).toEqual(["block", "record", "block", "record"]);
  });

  it("ИИ переводит недостающее и устаревшее, готовое не трогает", async () => {
    session.user = owner;
    const post = (b: unknown) => api.POST(new Request("http://x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }));
    await post({ lang: "en", kind: "record", ref: rec, values: { about: "A new bike chain" } });
    const v = await (await post({ lang: "en", kind: "record", ref: rec, ai: "missing", save: true })).json();
    expect(v.values).toEqual({ name: "EN: Цепь 9 скоростей" });
    expect([v.done, v.outdated]).toEqual([2, 0]);
    const t = Object.fromEntries(v.texts.map((x: { path: string; t: string }) => [x.path, x.t]));
    expect(t.about).toBe("A new bike chain");
  });

  it("товар каталога: название, описание, характеристики; на основном языке - оригинал", async () => {
    const [p] = await sql()`insert into products (name, price, currency, description, attributes, status)
      values ('Rower', 100, 'PLN', 'Opis', ${sql().json([{ key: "Kolor", value: "Czerwony" }] as never)}, 'published') returning id::text`;
    session.user = owner;
    const post = (b: unknown) => api.POST(new Request("http://x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }));
    const res = await post({ lang: "en", kind: "product", ref: p.id, values: { name: "Bike", "attributes.0.key": "Colour", "attributes.0.value": "Red" } });
    expect(res.status).toBe(200);
    expect([(await res.json()).done, 4]).toEqual([3, 4]);
    const row = { id: p.id as string, name: "Rower", description: "Opis", attributes: [{ key: "Kolor", value: "Czerwony" }] };
    await splitLang(["en"]);
    expect((await T.trProducts([row]))[0]).toEqual({ id: p.id, name: "Bike", description: "Opis", attributes: [{ key: "Colour", value: "Red" }] });
    newRequest();
    expect((await T.trProducts([row]))[0].name).toBe("Rower");
    await sql()`delete from products where id = ${p.id}`;
    expect(await T.pruneTranslations()).toBe(1);
  });

  it("название и контакты сайта; удалённая запись - перевод стирается при очистке", async () => {
    await setSetting("project_name", "Rowery");
    await setSetting("contacts", { values: {}, address: "Warszawa, ul. Długa 1" });
    const src = (await T.trSource("site", "site"))!;
    await T.saveTr(src, "en", { project_name: "Bikes", address: "Warsaw, Długa St 1" });
    await splitLang(["en"]);
    expect((await T.trSite({ project_name: "Rowery" })).project_name).toBe("Bikes");
    const { siteContacts } = await import("@/core/site/links");
    expect((await siteContacts()).address).toBe("Warsaw, Długa St 1");

    await sql()`delete from block_records where id = ${rec}`;
    expect(await T.pruneTranslations()).toBe(1);
  });
});
