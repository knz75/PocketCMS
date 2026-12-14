import { beforeEach, describe, expect, it, vi } from "vitest";
import { capabilitiesPrompt, describeCapabilities, DESIGNER_EVENTS, DESIGNER_SECTIONS, LIMITS } from "@/core/capabilities";
import { checkSpec, FIELD_TYPES, FORM_TYPES, type BlockSpec } from "@/core/declarative/spec";
import { SECTION_TYPES } from "@/core/sections";
import { RULE_EVENTS } from "@/core/notify/rules";

const structured = vi.fn();
vi.mock("@/core/llm", () => ({ structured: (...a: unknown[]) => structured(...a) }));
const { designSystem, DESIGN_SCHEMA } = await import("@/core/declarative/designer");
const { buildBlock } = await import("@/core/declarative/builder");

const off = describeCapabilities({ payments: false, payMethods: [], channels: [] });
const on = describeCapabilities({ payments: true, payMethods: ["PayPal"], channels: ["Telegram"] });

describe("реестр возможностей ядра", () => {
  it("не расходится с тем, что ядро проверяет: поля, секции, события", () => {
    expect(off.fields.map((f) => f.type)).toEqual(FIELD_TYPES);
    expect(off.fields.filter((f) => f.form).map((f) => f.type).sort()).toEqual([...FORM_TYPES].sort());
    for (const f of off.fields) expect(f.about.length, f.type).toBeGreaterThan(3);
    expect(off.sections.map((s) => s.type)).toEqual(SECTION_TYPES.map((d) => d.type));
    expect(off.events.map((e) => e.event)).toEqual(RULE_EVENTS.map((e) => e.key));
    for (const s of DESIGNER_SECTIONS) expect(SECTION_TYPES.some((d) => d.type === s)).toBe(true);
    for (const e of DESIGNER_EVENTS) expect(RULE_EVENTS.some((r) => r.key === e)).toBe(true);
  });

  it("схема ответа проектировщика берёт виды секций и события из реестра", () => {
    const props = DESIGN_SCHEMA.properties as Record<string, { items?: { properties?: Record<string, { enum?: string[] }> }; properties?: Record<string, { items?: { properties?: Record<string, { enum?: string[] }> } }> }>;
    expect(props.notify.items!.properties!.event.enum).toEqual(DESIGNER_EVENTS);
    expect(JSON.stringify(DESIGN_SCHEMA)).toContain(JSON.stringify({ enum: DESIGNER_SECTIONS }));
  });

  it("ограничения - те же, что в проверке описания блока", () => {
    const F = (i: number) => ({ key: `f${i}`, label: `Поле ${i}`, type: "text" as const, required: i === 0 });
    const spec = (n: number): BlockSpec => ({ format: 1, id: "big", title: "Большой", version: "1.0.0", item: { name: "Запись", plural: "Записи" }, fields: Array.from({ length: n }, (_, i) => F(i)), title_field: "f0" });
    const ctx = { takenIds: [], takenPaths: [], knownBlocks: [], specs: {} };
    expect(checkSpec(spec(LIMITS.fields), ctx).ok).toBe(true);
    expect(checkSpec(spec(LIMITS.fields + 1), ctx).ok).toBe(false);
  });

  it("оплата: есть - рассказывает, как подключить; выключена - где включить", () => {
    expect(on.payments.about).toContain("подключено: PayPal");
    expect(off.payments.about).toContain("Каталоге блоков");
    expect(capabilitiesPrompt(on)).toContain("ЧЕГО CMS НЕ УМЕЕТ");
    expect(capabilitiesPrompt(on)).toContain("подключено: Telegram");
    for (const m of on.missing) expect(capabilitiesPrompt(on)).toContain(m.about);
  });
});

describe("ИИ-помощники получают справочник", () => {
  beforeEach(() => structured.mockReset().mockResolvedValue({ ok: false, reason: "disabled", error: "off" }));

  it("проектировщик: справочник в подсказке, оплата больше не «запрещена»", async () => {
    await designSystem({ messages: [{ role: "user", content: "Мастерская" }], current: null, ctx: { takenIds: [], installed: [] }, language: "ru", caps: on });
    const system: string = structured.mock.calls[0][0].system;
    expect(system).toContain("ЧТО УМЕЕТ CMS");
    expect(system).toContain("оплата есть");
    expect(system).not.toMatch(/Нельзя: оплата/);
  });

  it("конструктор блоков: тот же справочник", async () => {
    await buildBlock({ message: "Склад", current: null, installed: null, takenIds: [], takenPaths: [], language: "ru", caps: off });
    const system: string = structured.mock.calls[0][0].system;
    expect(system).toContain(capabilitiesPrompt(off));
  });
});
