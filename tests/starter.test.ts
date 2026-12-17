import { describe, expect, it } from "vitest";
import { sql } from "@/core/db/pg";
import { localizeStarter } from "@/core/site/starter";
import { useTestDb } from "./db";

// Стартовые страницы создаются миграциями по-русски; установщик переводит их на язык сайта.
describe("стартовые страницы на языке сайта", () => {
  useTestDb();
  const pages = () => sql()`select slug, title, in_menu, sections from pages where slug in ('home', 'contacts') order by slug`;

  it("английский сайт: заготовки переведены, заголовок - название сайта; свой текст не тронут", async () => {
    await sql()`update pages set sections = sections || '[{"type":"text","variant":"normal","text":"Мой собственный текст"}]'::jsonb where slug = 'home'`;
    await localizeStarter("en", "Spoke & Chain");
    const [contacts, home] = await pages();
    expect(home.title).toBe("Home");
    expect(contacts.title).toBe("Contacts");
    const s = home.sections as { type: string; title?: string; text?: string; button_label?: string; button_href?: string }[];
    expect(s[0].title).toBe("Spoke & Chain");
    expect(s[0].button_label).toBe("Learn more");
    expect(s[0].button_href).toBe("#features");
    expect(JSON.stringify(home.sections)).not.toMatch(/Коротко|Первое|Вопросы и ответы|Связаться/);
    expect(s.at(-1)!.text).toBe("Мой собственный текст");
    expect(JSON.stringify(contacts.sections)).toContain("Get in touch");
  });

  it("польский сайт: заготовки по-польски (из английских тоже)", async () => {
    await localizeStarter("pl", "Pracownia");
    const [contacts, home] = await pages();
    expect(home.title).toBe("Strona główna");
    expect(contacts.title).toBe("Kontakt");
    expect(JSON.stringify(home.sections)).toContain("Najważniejsze w skrócie");
    expect(JSON.stringify(home.sections)).not.toMatch(/The essentials|Learn more/);
  });

  it("вернулись к русскому - заготовки снова русские", async () => {
    await localizeStarter("ru", "Spoke & Chain");
    const [contacts, home] = await pages();
    expect(home.title).toBe("Главная");
    expect(contacts.title).toBe("Контакты");
    expect(JSON.stringify(home.sections)).toContain("Главное коротко");
  });
});
