import { describe, expect, it } from "vitest";
import { clientIp, limiter, pruneRateHits } from "@/core/http/limit";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

describe("ограничение попыток (вход в админку)", () => {
  useTestDb();

  it("после max неудач - стоп, через окно - снова можно; сброс после удачи; счёт в базе", async () => {
    const l = limiter("test-login", 3, 60_000);
    for (let i = 0; i < 3; i++) {
      expect(await l.blocked("1.2.3.4")).toBe(false);
      await l.hit("1.2.3.4");
    }
    expect(await l.blocked("1.2.3.4")).toBe(true);
    expect(await l.retryAfter("1.2.3.4")).toBeGreaterThan(0);
    expect(await l.blocked("5.6.7.8")).toBe(false); // другой адрес не страдает
    // Другой процесс (новый счётчик с тем же именем) видит те же попытки.
    expect(await limiter("test-login", 3, 60_000).blocked("1.2.3.4")).toBe(true);
    // Адрес в базе не хранится открыто.
    const keys = await sql()`select key from rate_hits where name = 'test-login'`;
    expect(keys.some((k) => String(k.key).includes("1.2.3.4"))).toBe(false);
    // Окно прошло.
    await sql()`update rate_hits set at = at - interval '2 minutes'`;
    expect(await l.blocked("1.2.3.4")).toBe(false);
    await l.hit("1.2.3.4");
    await l.reset("1.2.3.4");
    expect(await l.count("1.2.3.4")).toBe(0);
  });

  it("take: проверка и запись разом; очистка старых отметок", async () => {
    const l = limiter("test-take", 2, 60_000);
    expect(await l.take("k")).toBe(false);
    expect(await l.take("k")).toBe(false);
    expect(await l.take("k")).toBe(true);
    await sql()`update rate_hits set at = now() - interval '2 days'`;
    expect(await pruneRateHits()).toBeGreaterThan(0);
  });

  it("адрес клиента: правый адрес X-Forwarded-For (его дописал свой прокси), левое клиент мог подделать", () => {
    const req = (xff?: string, extra: Record<string, string> = {}) => new Request("http://x", { headers: { ...(xff ? { "x-forwarded-for": xff } : {}), ...extra } });
    expect(clientIp(req("6.6.6.6, 9.9.9.9"))).toBe("9.9.9.9");
    expect(clientIp(req("9.9.9.9"))).toBe("9.9.9.9");
    expect(clientIp(req("6.6.6.6, 9.9.9.9, 10.0.0.1"))).toBe("9.9.9.9"); // внутренний прокси пропущен
    expect(clientIp(req(undefined, { "x-real-ip": "8.8.8.8" }))).toBe("8.8.8.8");
    expect(clientIp(req())).toBe("local");
  });
});
