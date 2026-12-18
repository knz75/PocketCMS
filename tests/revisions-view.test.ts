import { beforeAll, describe, expect, it, vi } from "vitest";
import { useTestDb } from "./db";

// Cookie браузера: вход через настоящую сессию.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n) } : undefined),
    set: (n: string, v: string) => void jar.set(n, v),
    delete: (n: string) => void jar.delete(n),
  }),
  headers: async () => new Headers(),
}));
vi.mock("@/core/llm", () => ({ structured: async () => ({}), llmEnabled: async () => false }));

const { installBlocks } = await import("@/core/registry");
const { createUser, signIn } = await import("@/core/auth");
const { revisionItems } = await import("@/core/revisions/restore");
const route = await import("@/app/api/revisions/route");

describe("история страницы: посмотреть версию до возврата", () => {
  useTestDb();
  let pageId = "";
  beforeAll(async () => {
    await installBlocks(["pages", "theme"]);
    await (await import("@/core/db/settings")).setSetting("install_done", true);
    const pages = (await import("@/blocks/pages/server")).default;
    const gallery = (img: string) => [{ type: "gallery", variant: "grid", items: [{ title: "1" }, { title: img }, { title: "3" }] }];
    const a = (await pages.apply!({ draft: { title: "Портфолио", slug: "portfolio", body: "", sections: gallery("старое фото") } })) as { id: string };
    pageId = a.id;
    await pages.apply!({ draft: { id: pageId, title: "Портфолио", slug: "portfolio", body: "", sections: gallery("новое фото") } });
  });

  it("версия отдаётся целиком, страница на сайте не меняется", async () => {
    const [v] = await revisionItems("page", pageId, null);
    const get = () => route.GET(new Request(`http://x/api/revisions?id=${v.id}`));

    expect((await get()).status).toBe(401); // без входа - нельзя

    await createUser("owner@site.test", "owner-password", "admin");
    await signIn("owner@site.test", "owner-password");
    const r = await get();
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.id).toBe(v.id);
    expect(body.data.sections[0].items[1].title).toBe("старое фото");

    const { sql } = await import("@/core/db/pg");
    const [p] = await sql()`select sections from pages where id = ${pageId}`;
    expect((p.sections as { items: { title: string }[] }[])[0].items[1].title).toBe("новое фото");

    expect((await route.GET(new Request("http://x/api/revisions?id=999999"))).status).toBe(404);
  });
});
