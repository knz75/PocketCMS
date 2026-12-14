import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkSpec, type BlockSpec } from "@/core/declarative/spec";

const structured = vi.fn();
vi.mock("@/core/llm", () => ({ structured: (...a: unknown[]) => structured(...a) }));
const { designSystem, checkPlan, DESIGN_SCHEMA } = await import("@/core/declarative/designer");
const { validate } = await import("@/core/validator");

const F = (key: string, label: string, type: string, extra: Record<string, unknown> = {}) => ({
  key, label, type, required: false, hint: null, options: null, min: null, max: null, suffix: null, public: true, ref: null, warn_below: null, ...extra,
});
const base = {
  description: "", image_field: null, order: "newest", ai: { enabled: false, instructions: null, example: null }, statuses: [], status_public: false, form: { enabled: false, title: "", fields: [], button: null, success: null, consent: null, path: null, menu: null }, totals: [],
  site: { enabled: false, path: "x", title: "", menu: null, intro: null, layout: "list", card: [], detail: false },
};
// Модель называет блок клиентов "products" - этот id занят встроенным блоком: должен получить свободный, а связи - пойти за ним.
const clients = {
  ...base, id: "products", title: "Клиенты", item: { name: "Клиент", plural: "Клиенты" }, title_field: "name",
  fields: [F("name", "Имя", "text", { required: true }), F("phone", "Телефон", "phone", { public: false })],
  totals: [{ key: "debt", label: "Долг", op: "sum", block: "repairs", link: "client", value: "price", stages: [], where_field: "paid", where_value: false, suffix: "zł", public: false }],
};
const repairs = {
  ...base, id: "repairs", title: "Ремонты", item: { name: "Ремонт", plural: "Ремонты" }, title_field: "title",
  fields: [F("title", "Работа", "text", { required: true }), F("client", "Клиент", "ref", { ref: "products" }), F("price", "Цена", "number"), F("paid", "Оплачено", "checkbox")],
  statuses: [{ key: "new", label: "Принят" }, { key: "done", label: "Выдан" }],
};
const requests = {
  ...base, id: "requests", title: "Заявки", item: { name: "Заявка", plural: "Заявки" }, title_field: "name",
  fields: [F("name", "Имя", "text", { required: true }), F("phone", "Телефон", "phone", { required: true })],
  statuses: [{ key: "new", label: "Новая" }, { key: "done", label: "Обработана" }],
  form: { enabled: true, title: "Запись на ремонт", fields: ["name"], button: null, success: null, consent: "Согласен", path: "zapis", menu: "Запись" },
};
const services = {
  ...base, id: "services", title: "Услуги", item: { name: "Услуга", plural: "Услуги" }, title_field: "title", order: "manual",
  fields: [F("title", "Название", "text", { required: true }), F("price", "Цена от", "number")],
  site: { enabled: true, path: "uslugi", title: "Услуги", menu: "Услуги", intro: null, layout: "grid", card: ["price"], detail: false },
};
const sec = (o: Record<string, unknown>) => ({ type: "text", title: null, text: null, block: null, limit: null, button_label: null, button_href: null, ...o });
const plan = (o: Record<string, unknown> = {}) => ({
  ok: true,
  data: {
    step: "plan", say: "Вот система.", questions: [],
    blocks: [clients, repairs, requests, services],
    home: {
      title: "Автосервис",
      sections: [
        sec({ type: "hero", title: "Автосервис у дома", text: "Быстро и честно", button_label: "Записаться", button_href: "/zapis" }),
        sec({ type: "records", title: "Услуги", block: "services", limit: 6 }),
        sec({ type: "form", block: "requests" }),
        sec({ type: "records", block: "products" }), // клиенты на сайте? блок без сайта - секция допустима, но покажет пусто; главное - id переименован
        sec({ type: "records", block: "ghosts" }), // такого блока нет - секция отбрасывается
      ],
    },
    notify: [
      { block: "requests", event: "created_site", stage: null },
      { block: "repairs", event: "status_changed", stage: "done" },
      { block: "products", event: "status_changed", stage: null }, // у клиентов статусов нет - отбрасывается
    ],
    ...o,
  },
});
const ctx = { takenIds: ["products", "pages", "theme", "showcase"], installed: [] as BlockSpec[] };
const input = (o = {}) => ({ messages: [{ role: "user" as const, content: "У меня автосервис" }], current: null, ctx, language: "ru", ...o });

beforeEach(() => structured.mockReset());

describe("проектировщик", () => {
  it("образцы ответов модели проходят строгую схему (как у настоящего ИИ)", () => {
    expect(validate(DESIGN_SCHEMA, plan().data)).toMatchObject({ ok: true });
    expect(validate(DESIGN_SCHEMA, { step: "ask", say: "?", questions: ["a"], blocks: [], home: null, notify: [] })).toMatchObject({ ok: true });
    expect(validate(DESIGN_SCHEMA, { ...plan().data, blocks: [{ ...services, form: null }] }).ok).toBe(false);
  });

  it("неясно - задаёт вопросы", async () => {
    structured.mockResolvedValueOnce({ ok: true, data: { step: "ask", say: "Понял, у вас сервис.", questions: ["Ведёте долги клиентов?", "Нужна запись с сайта?"], blocks: [], home: null, notify: [] } });
    expect(await designSystem(input())).toEqual({ ok: true, step: "ask", say: "Понял, у вас сервис.", questions: ["Ведёте долги клиентов?", "Нужна запись с сайта?"] });
  });

  it("план: свободные id, связи и итоги идут за переименованием, форма дополнена обязательными полями", async () => {
    structured.mockResolvedValueOnce(plan());
    const r = await designSystem(input());
    if (!r.ok || r.step !== "plan") throw new Error(JSON.stringify(r));
    expect(r.errors).toEqual([]);
    const ids = r.plan.blocks.map((b) => b.id);
    expect(ids).toEqual(["products-2", "repairs", "requests", "services"]);
    const rep = r.plan.blocks[1];
    expect(rep.fields.find((f) => f.key === "client")).toMatchObject({ type: "ref", ref: "products-2" });
    expect(r.plan.blocks[0].totals![0]).toMatchObject({ block: "repairs", where: { paid: false } });
    expect(r.plan.blocks[2].form).toMatchObject({ fields: ["name", "phone"], path: "zapis", menu: "Запись", consent: "Согласен" });
    // секция с несуществующим блоком выброшена, блок секции переименован
    expect(r.plan.home!.sections.map((s) => s.type)).toEqual(["hero", "records", "form", "records"]);
    expect(r.plan.home!.sections[3].block).toBe("products-2");
    // уведомления: о заявках с сайта и о статусе «Выдан»; несуществующее событие отброшено
    expect(r.plan.notify).toEqual([
      { block: "requests", event: "created_site", stage: null },
      { block: "repairs", event: "status_changed", stage: "done" },
    ]);
    // каждый блок плана проходит обычную проверку в окружении остальных
    expect(checkPlan(r.plan, ctx).ok).toBe(true);
  });

  it("одинаковые адреса у блоков плана разводятся", async () => {
    const svc2 = { ...services, id: "prices", title: "Цены" };
    structured.mockResolvedValueOnce(plan({ blocks: [services, svc2], home: null }));
    const r = await designSystem(input());
    if (!r.ok || r.step !== "plan") throw new Error();
    expect(r.plan.blocks.map((b) => b.site?.path)).toEqual(["uslugi", "uslugi-2"]);
  });

  it("связь на блок, которого нет, становится обычным текстом", async () => {
    const orphan = { ...repairs, fields: [...repairs.fields, F("car", "Машина", "ref", { ref: "cars" })] };
    structured.mockResolvedValueOnce(plan({ blocks: [clients, orphan], home: null }));
    const r = await designSystem(input());
    if (!r.ok || r.step !== "plan") throw new Error();
    expect(r.plan.blocks[1].fields.find((f) => f.key === "car")?.type).toBe("text");
  });

  it("план с ошибкой - второй круг: модель видит ошибки и исправляет", async () => {
    // итог по статусу, которого у ремонтов нет
    const badClients = { ...clients, totals: [{ ...clients.totals[0], op: "count", value: null, stages: ["lost"] }] };
    structured.mockResolvedValueOnce(plan({ blocks: [badClients, repairs], home: null })).mockResolvedValueOnce(plan({ blocks: [clients, repairs], home: null }));
    const r = await designSystem(input());
    if (!r.ok || r.step !== "plan") throw new Error();
    expect(structured).toHaveBeenCalledTimes(2);
    const repairMsg = structured.mock.calls[1][0].messages.at(-1).content;
    expect(repairMsg).toContain("нет статуса «lost»");
    expect(r.errors).toEqual([]);
  });

  it("исправить не вышло - план показывается с ошибками, ставить нельзя", async () => {
    const badClients = { ...clients, totals: [{ ...clients.totals[0], op: "count", value: null, stages: ["lost"] }] };
    structured.mockResolvedValue(plan({ blocks: [badClients, repairs], home: null }));
    const r = await designSystem(input());
    if (!r.ok || r.step !== "plan") throw new Error();
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it("не вошедшие секции и уведомления не теряются молча - план сообщает, что и почему", async () => {
    structured.mockResolvedValueOnce(plan());
    const r = await designSystem(input());
    if (!r.ok || r.step !== "plan") throw new Error();
    expect(structured).toHaveBeenCalledTimes(1); // ради этого второй круг к ИИ не нужен
    expect(r.errors).toEqual([]);
    expect(r.plan.home?.sections.some((s) => s.block === "ghosts")).toBe(false);
    expect(r.dropped).toHaveLength(2);
    expect(r.dropped[0]).toMatch(/^Секция главной «[^»]+»: (?!Секция)/);
    expect(r.dropped[1]).toMatch(/Уведомление о «Клиенты»: такого события у блока нет/);
  });

  it("обновление установленного блока: убранные ИИ поля возвращаются, человеку сказано", async () => {
    const installed: BlockSpec = { format: 1, id: "services", title: "Услуги", version: "1.0.0", item: { name: "Услуга", plural: "Услуги" }, title_field: "title",
      fields: [{ key: "title", label: "Название", type: "text", required: true }, { key: "price", label: "Цена от", type: "number" }, { key: "days", label: "Срок, дней", type: "number" }],
      site: { path: "uslugi", title: "Услуги", menu: "Услуги" } };
    // ИИ вернул блок с тем же id, но без «Срок, дней» и с новым полем
    const changed = { ...services, fields: [...services.fields, F("photo", "Фото", "image")] };
    structured.mockResolvedValueOnce(plan({ blocks: [changed], home: null, notify: [] }));
    const r = await designSystem(input({ ctx: { takenIds: ["products", "services"], installed: [installed] } }));
    if (!r.ok || r.step !== "plan") throw new Error();
    expect(r.errors).toEqual([]);
    expect(r.plan.blocks[0].id).toBe("services");
    expect(r.plan.blocks[0].fields.map((f) => f.key)).toEqual(["title", "price", "photo", "days"]);
    expect(r.dropped).toContain("У «Услуги» ИИ убрал поле «Срок, дней» - оно оставлено, чтобы не пропали данные");
  });

  it("ИИ выключен - понятная причина", async () => {
    structured.mockResolvedValueOnce({ ok: false, reason: "disabled", error: "off" });
    expect(await designSystem(input())).toMatchObject({ ok: false, reason: "disabled" });
  });
});

describe("checkPlan - проверка плана перед установкой", () => {
  const good = async () => {
    structured.mockResolvedValueOnce(plan());
    const r = await designSystem(input());
    if (!r.ok || r.step !== "plan") throw new Error();
    return r.plan;
  };
  it("подделанный план отклоняется", async () => {
    const p = await good();
    const bad = structuredClone(p);
    bad.blocks[1].fields[1].ref = "ghosts";
    bad.blocks[3].site!.path = "zapis"; // занят формой заявок
    bad.home!.sections.push({ type: "button", button_label: "x", button_href: "javascript:1" });
    bad.notify = [{ block: "services", event: "created_site", stage: null }];
    const r = checkPlan(bad, ctx);
    const m = r.ok ? [] : r.errors.map((e) => e.message).join("\n");
    expect(m).toContain("Ремонты:");
    expect(m).toContain("/zapis уже занят");
    expect(m).toContain("Главная:");
    expect(m).toContain("Уведомление о «Услуги»");
  });
  it("встроенный id нельзя занять, пустой план нельзя", async () => {
    const p = await good();
    const bad = structuredClone(p);
    bad.blocks[0].id = "products";
    expect(checkPlan(bad, ctx).ok).toBe(false);
    expect(checkPlan({ blocks: [] }, ctx)).toMatchObject({ ok: false });
  });
  it("блок плана может обновить уже установленный загруженный блок", async () => {
    const p = await good();
    const installed = p.blocks[3];
    const r = checkPlan({ blocks: [{ ...installed, version: "1.1.0" }] }, { takenIds: [...ctx.takenIds, installed.id], installed: [installed] });
    expect(r.ok).toBe(true);
    expect(checkSpec(installed).ok).toBe(true);
  });
});
