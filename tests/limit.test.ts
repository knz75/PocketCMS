import { describe, expect, it, vi } from "vitest";
import { clientIp, limiter } from "@/core/http/limit";

describe("ограничение попыток (вход в админку)", () => {
  it("после max неудач - стоп, через окно - снова можно; сброс после удачи", () => {
    vi.useFakeTimers();
    const l = limiter("test-login", 3, 60_000);
    for (let i = 0; i < 3; i++) {
      expect(l.blocked("1.2.3.4")).toBe(false);
      l.hit("1.2.3.4");
    }
    expect(l.blocked("1.2.3.4")).toBe(true);
    expect(l.retryAfter("1.2.3.4")).toBeGreaterThan(0);
    expect(l.blocked("5.6.7.8")).toBe(false); // другой адрес не страдает
    vi.advanceTimersByTime(60_001);
    expect(l.blocked("1.2.3.4")).toBe(false);
    l.hit("1.2.3.4");
    l.reset("1.2.3.4");
    expect(l.count("1.2.3.4")).toBe(0);
    vi.useRealTimers();
  });
  it("адрес клиента за прокси", () => {
    expect(clientIp(new Request("http://x", { headers: { "x-forwarded-for": "9.9.9.9, 10.0.0.1" } }))).toBe("9.9.9.9");
    expect(clientIp(new Request("http://x", { headers: { "x-real-ip": "8.8.8.8" } }))).toBe("8.8.8.8");
    expect(clientIp(new Request("http://x"))).toBe("local");
  });
});
