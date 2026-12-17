import { afterEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "./db";

// Cookie браузера: тест подменяет хранилище next/headers.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n) } : undefined),
    set: (n: string, v: string) => void jar.set(n, v),
    delete: (n: string) => void jar.delete(n),
  }),
  headers: async () => new Headers(),
}));

const route = await import("@/app/api/install/[step]/route");
const { installCode, sameCode } = await import("@/core/system/install-code");

const call = (step: string, body?: unknown, ip = "203.0.113.7") =>
  (body === undefined ? route.GET : route.POST)(
    new Request(`http://x/api/install/${step}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve({ step }) }
  );

describe("код установки: свежий сайт не займёт посторонний", () => {
  useTestDb();
  afterEach(() => {
    vi.unstubAllEnvs();
    jar.clear();
  });

  it("в рабочем режиме установщик без кода закрыт, с верным кодом - открыт", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await call("state")).status).toBe(403);
    expect((await call("admin", { email: "x@y.z", password: "password123" })).status).toBe(403);

    const bad = await call("code", { code: "AAAAA-BBBBB" });
    expect(bad.status).toBe(400);
    expect(jar.size).toBe(0);

    // регистр и дефис не важны
    const ok = await call("code", { code: installCode().toLowerCase().replace("-", "") });
    expect(ok.status).toBe(200);
    expect((await call("state")).status).toBe(200);
  });

  it("подбор кода: после 10 неверных попыток - пауза", async () => {
    vi.stubEnv("NODE_ENV", "production");
    for (let i = 0; i < 10; i++) expect((await call("code", { code: "WRONG-CODE" + i }, "198.51.100.9")).status).toBe(400);
    expect((await call("code", { code: installCode() }, "198.51.100.9")).status).toBe(429);
    expect((await call("code", { code: installCode() }, "198.51.100.10")).status).toBe(200);
  });

  it("локально (npm run dev) код не нужен; свой код - переменной INSTALL_CODE", async () => {
    expect((await call("state")).status).toBe(200);
    vi.stubEnv("INSTALL_CODE", "my-own-code");
    expect(installCode()).toBe("my-own-code");
    expect(sameCode("MY OWN CODE")).toBe(true);
    expect(sameCode("")).toBe(false);
  });
});
