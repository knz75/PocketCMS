import { describe, expect, it } from "vitest";
import { CONTACT_KINDS, checkContact, cleanContacts, contactHref, contactText, filledContacts } from "@/core/site/contacts";
import { HREF, cleanSections, newSection } from "@/core/sections";
import { LEADS_SPEC } from "@/core/site/leads";
import { checkSpec } from "@/core/declarative/spec";
import { sql } from "@/core/db/pg";
import { useTestDb } from "./db";

describe("контакты сайта (v1.5)", () => {
  it("ссылки мессенджеров для всего мира, а не только Telegram", () => {
    expect(contactHref("phone", "+48 600 123-456")).toBe("tel:+48600123456");
    expect(contactHref("whatsapp", "+48 600 123 456")).toBe("https://wa.me/48600123456");
    expect(contactHref("telegram", "@masterles")).toBe("https://t.me/masterles");
    expect(contactHref("telegram", "https://t.me/masterles")).toBe("https://t.me/masterles");
    expect(contactHref("messenger", "masterles.pl")).toBe("https://m.me/masterles.pl");
    expect(contactHref("viber", "+48600123456")).toBe("viber://chat?number=%2B48600123456");
    expect(contactHref("instagram", "https://instagram.com/masterles/")).toBe("https://instagram.com/masterles/");
    expect(contactHref("email", "hi@ex.pl")).toBe("mailto:hi@ex.pl");
    expect(contactHref("phone", "")).toBeNull();
    expect(contactText("instagram", "masterles")).toBe("@masterles");
    expect(CONTACT_KINDS.filter((d) => d.chat).map((d) => d.kind)).toEqual(expect.arrayContaining(["whatsapp", "messenger", "telegram", "viber", "signal", "line"]));
  });

  it("неверные значения не проходят, опасные ссылки отбрасываются", () => {
    expect("error" in checkContact("phone", "12")).toBe(true);
    expect("error" in checkContact("email", "nope")).toBe(true);
    expect("error" in checkContact("telegram", "javascript:alert(1)")).toBe(true);
    expect("error" in checkContact("instagram", "http://insecure.example/x")).toBe(true);
    const r = cleanContacts({
      values: { phone: "+48 600 123 456", whatsapp: "abc", telegram: "@ok_name", evil: "x" },
      address: "  Варшава  ",
    });
    expect(r.contacts.values).toEqual({ phone: "+48 600 123 456", telegram: "ok_name" });
    expect(r.contacts.address).toBe("Варшава");
    // Неверный WhatsApp не сохраняется, владелец видит, почему.
    expect(r.errors.join(" ")).toMatch(/WhatsApp/);
    expect(filledContacts(r.contacts).map((f) => f.def.kind)).toEqual(["phone", "telegram"]);
  });

  it("кнопки ведут к секции страницы и к контакту, а не только по адресу", () => {
    for (const ok of ["#contacts", "#form", "#top", "contact:whatsapp", "/uslugi", "https://example.com/a", "tel:+48600", "mailto:a@b.pl"]) expect(HREF.test(ok)).toBe(true);
    for (const bad of ["javascript:alert(1)", "contact:", "#", "data:text/html,x", "ftp://x"]) expect(HREF.test(bad)).toBe(false);
    const s = { ...newSection("button"), button_href: "contact:whatsapp" };
    expect(cleanSections([s], [], []).errors).toEqual([]);
    // Секция «Контакты» без своих строк - нормально: данные из «Контактов сайта».
    expect(cleanSections([newSection("contacts")], [], []).errors).toEqual([]);
    expect(newSection("contacts").items).toBeUndefined();
  });

  it("кнопки связи в оформлении - только телефон и мессенджеры, контакты в оформлении не хранятся", async () => {
    const { readConfig } = await import("@/blocks/theme/server");
    const c = readConfig({ theme: "clean", contact_header: "phone", contact_float: "instagram", contacts: { values: { phone: "+48600123456" } }, site_name: "X" });
    expect(c.contact_header).toBe("phone");
    expect(c.contact_float).toBeNull();
    expect("contacts" in c || "site_name" in c).toBe(false);
  });

  it("готовый блок заявок проходит проверку описания блока", () => {
    const r = checkSpec(LEADS_SPEC, { takenIds: ["pages", "theme"], knownBlocks: [] });
    expect(r.ok).toBe(true);
  });
});

describe("обновление базы 014: стартовая главная без страницы контактов", () => {
  useTestDb();

  it("кнопки «Связаться» ведут к секции контактов, если страницы /contacts нет", async () => {
    // Как у владельца, удалившего страницу контактов: повторяем шаг миграции на такой базе.
    await sql()`delete from pages where slug = 'contacts'`;
    await sql()`update pages set sections = sections || '[{"type":"button","button_label":"Связаться","button_href":"/contacts"}]'::jsonb where is_home`;
    const fs = await import("node:fs");
    const path = await import("node:path");
    const text = fs.readFileSync(path.join(process.cwd(), "core/migrations/014_site_contacts.sql"), "utf8");
    await sql().unsafe(text);
    const [home] = await sql()`select sections from pages where is_home`;
    const json = JSON.stringify(home.sections);
    expect(json).not.toContain('"/contacts"');
    expect(json).toContain('"button_href":"#contacts"');
    expect(cleanSections(home.sections, [], []).errors).toEqual([]);
  });
});
