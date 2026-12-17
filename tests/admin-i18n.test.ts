import { describe, expect, it, afterEach } from "vitest";
import { __, langFrom, setAdminLang, translateBody } from "@/core/i18n/admin";
import { EN } from "@/core/i18n/en";
import { PL } from "@/core/i18n/pl";

afterEach(() => setAdminLang("ru"));

describe("админка RU/EN", () => {
  it("по-русски фраза остаётся как есть, подстановки работают", () => {
    expect(__("Сохранить")).toBe("Сохранить");
    expect(__("Удалить «{0}»?", { 0: "Отзывы" })).toBe("Удалить «Отзывы»?");
  });
  it("по-английски - из словаря, нет перевода - русский", () => {
    setAdminLang("en");
    expect(__("Сохранить")).toBe("Save");
    expect(__("Удалить «{0}»?", { 0: "X" })).toBe("Delete “X”?");
    expect(__("Фраза, которой нет в словаре")).toBe("Фраза, которой нет в словаре");
  });
  it("готовые сообщения сервера переводятся по шаблону", () => {
    setAdminLang("en");
    expect(__("Не длиннее 200 символов")).toBe("No longer than 200 characters");
    expect(__("Блок «Заметки» обновлён до версии 1.2.0.")).toBe("The block “Заметки” is updated to version 1.2.0.");
    expect(translateBody({ error: "Неверный JSON", errors: [{ message: "Заполните поле" }] })).toEqual({ error: "Invalid JSON", errors: [{ message: "Fill in this field" }] });
  });
  it("списки и данные ответа не портятся: массив остаётся массивом", () => {
    setAdminLang("en");
    const list = [{ id: "pages", title: "Страницы" }];
    expect(translateBody(list)).toBe(list);
    expect(Array.isArray(translateBody(list))).toBe(true);
    const body = { ok: true, items: [1, 2], error: "Неверный JSON" };
    expect(translateBody(body)).toEqual({ ok: true, items: [1, 2], error: "Invalid JSON" });
  });
    it("язык по умолчанию - по браузеру, выбор в cookie главнее", () => {
    expect(langFrom(undefined, "ru-RU,ru;q=0.9")).toBe("ru");
    expect(langFrom(undefined, "de-DE,de;q=0.9")).toBe("en");
    expect(langFrom("ru", "en-US")).toBe("ru");
  });
  it("служебные фразы ИИ-мастера записей переводятся, вложенная фраза тоже", () => {
    setAdminLang("en");
    expect(__("Сохранено. Следующая запись? Вставьте текст или ссылку - я заполню запись «Part».")).toBe("Saved. Next record? Paste text or a link - I will fill in the “Part” record.");
    expect(__("Редактируем «Brake bleed». Что поменять?")).toBe("Editing “Brake bleed”. What should I change?");
  });

  it("в словаре подстановки совпадают", () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const [ru, en] of Object.entries(EN)) expect(ph(en), ru).toBe(ph(ru));
  });
});

describe("админка по-польски", () => {
  it("из словаря, по шаблону, вложенная фраза; нет польского - английский", () => {
    setAdminLang("pl");
    expect(__("Сохранить")).toBe("Zapisz");
    expect(__("Удалить «{0}»?", { 0: "X" })).toBe("Usunąć „X”?");
    expect(__("Не длиннее 200 символов")).toBe("Nie dłużej niż 200 znaków");
    expect(translateBody({ error: "Неверный JSON" })).toEqual({ error: "Nieprawidłowy JSON" });
    expect(__("Фраза, которой нет в словаре")).toBe("Фраза, которой нет в словаре");
  });
  it("язык браузера: польский, по порядку предпочтения; cookie главнее", () => {
    expect(langFrom(undefined, "pl-PL,pl;q=0.9,en-US;q=0.8,en;q=0.7")).toBe("pl");
    expect(langFrom(undefined, "de-DE,pl;q=0.8,en;q=0.5")).toBe("pl");
    expect(langFrom(undefined, "en;q=0.4,pl;q=0.9")).toBe("pl");
    expect(langFrom(undefined, "uk-UA")).toBe("ru");
    expect(langFrom(undefined, "en-GB,pl;q=0.5")).toBe("en");
    expect(langFrom("en", "pl-PL")).toBe("en");
    expect(langFrom("pl", "ru-RU")).toBe("pl");
    expect(langFrom(undefined, "")).toBe("ru");
  });
  it("польский словарь полный, подстановки совпадают", () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    expect(Object.keys(PL).sort()).toEqual(Object.keys(EN).sort());
    for (const [ru, pl] of Object.entries(PL)) expect(ph(pl), ru).toBe(ph(ru));
  });
});
