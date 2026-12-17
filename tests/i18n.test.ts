import { describe, expect, it } from "vitest";
import { BUILTIN, contactAction, dirOf, fill, isLanguage, LANGUAGE_CODES, languageName, RU, SITE_KEYS, siteStrings } from "@/core/site/i18n";
import { allCurrencies, currencyDigits, formatPrice, isCurrency, providerAmount, roundMinor } from "@/core/site/money";
import { cleanData, RU_MSGS } from "@/core/declarative/records";
import type { BlockSpec } from "@/core/declarative/spec";

describe("язык сайта (v1.6)", () => {
  it("готовые переводы полные и сохраняют {подстановки}", () => {
    for (const [lang, dict] of Object.entries(BUILTIN)) {
      expect(Object.keys(dict).sort(), lang).toEqual([...SITE_KEYS].sort());
      for (const k of SITE_KEYS) {
        expect(dict[k].trim(), `${lang}.${k}`).not.toBe("");
        expect(dict[k].match(/\{\w+\}/g) ?? [], `${lang}.${k}`).toEqual(RU[k].match(/\{\w+\}/g) ?? []);
      }
    }
    // Готовые переводы не на русском (кроме самого русского): частая ошибка копирования.
    for (const lang of ["en", "de", "es", "fr", "pl", "ja", "ar"]) expect(BUILTIN[lang].form_send).not.toBe(RU.form_send);
  });

  it("любой язык: свои надписи > готовый перевод > английский", () => {
    expect(siteStrings("de").form_send).toBe("Senden");
    expect(siteStrings("sw").form_send).toBe("Send"); // суахили: готового нет - английский
    expect(siteStrings("sw", { form_send: "Tuma" }).form_send).toBe("Tuma");
    expect(siteStrings("de", { form_send: "  " }).form_send).toBe("Senden"); // пустая правка - стандартная надпись
    expect(fill(siteStrings("en").write_to, { name: "WhatsApp" })).toBe("Message on WhatsApp");
    expect(contactAction({ kind: "phone", label: "Телефон", chat: true }, siteStrings("de"))).toBe("Anrufen");
    expect(contactAction({ kind: "telegram", label: "Telegram", chat: true }, siteStrings("pl"))).toBe("Napisz na Telegram");
  });

  it("десятки языков, справа налево для арабского и иврита", () => {
    expect(LANGUAGE_CODES.length).toBeGreaterThan(80);
    expect(new Set(LANGUAGE_CODES).size).toBe(LANGUAGE_CODES.length);
    expect(isLanguage("he") && isLanguage("ko") && !isLanguage("xx")).toBe(true);
    expect(dirOf("ar")).toBe("rtl");
    expect(dirOf("he")).toBe("rtl");
    expect(dirOf("de")).toBe("ltr");
    expect(languageName("de")).toBe("Немецкий");
  });

  it("ошибки формы на языке сайта, в админке - по-русски", () => {
    const spec = { id: "x", fields: [{ key: "name", label: "Имя", type: "text", required: true }, { key: "age", label: "Возраст", type: "number", min: 18 }] } as unknown as BlockSpec;
    expect(cleanData(spec, { age: 5 }).errors.map((e) => e.message)).toEqual(["Заполните поле", "Не меньше 18"]);
    const t = siteStrings("en");
    const en = { ...RU_MSGS, required: t.v_required, min: t.v_min };
    expect(cleanData(spec, { age: 5 }, en).errors.map((e) => e.message)).toEqual(["Please fill in this field", "At least 18"]);
  });
});

describe("валюты (v1.6)", () => {
  it("все валюты мира из Intl", () => {
    expect(allCurrencies().length).toBeGreaterThan(100);
    expect(isCurrency("PLN") && isCurrency("JPY") && isCurrency("KWD")).toBe(true);
    expect(isCurrency("XYZ") || isCurrency("pln")).toBe(false);
  });

  it("цена по правилам языка и валюты", () => {
    const sp = (s: string) => s.replace(/[  ]/g, " ");
    expect(sp(formatPrice(1234.5, "PLN", "pl"))).toBe("1234,50 zł");
    expect(formatPrice(1234.5, "USD", "en")).toBe("$1,234.50");
    expect(formatPrice(1200, "USD", "en")).toBe("$1,200");
    expect(formatPrice(1234.5, "JPY", "ja")).toMatch(/1,23[45]/);
    expect(sp(formatPrice(10, "EUR", "de"))).toBe("10 €");
  });

  it("сумма для Stripe в единицах валюты: иена без копеек, динар с тысячными", () => {
    expect(currencyDigits("USD")).toBe(2);
    expect(currencyDigits("JPY")).toBe(0);
    expect(currencyDigits("KWD")).toBe(3);
    expect(providerAmount(1250, "USD")).toBe(1250); // $12.50 -> 1250 центов
    expect(providerAmount(123500, "JPY")).toBe(1235); // ¥1235 -> 1235 (а не 123500!)
    expect(providerAmount(1250, "KWD")).toBe(12500); // 12.50 KWD -> 12500 филсов
    expect(roundMinor(123456, "JPY")).toBe(123500);
    expect(roundMinor(123456, "PLN")).toBe(123456);
  });
});

describe("число с единицей поля на сайте", () => {
  it("валюта в подписи поля - цена по правилам языка; остальные единицы - как есть", async () => {
    const { formatWithUnit } = await import("@/core/site/money");
    expect(formatWithUnit(12, "$", "en")).toBe("$12");
    expect(formatWithUnit(12.5, "zł", "pl")).toMatch(/^12,50\s?zł$/);
    expect(formatWithUnit(12, "USD", "en")).toBe("$12");
    expect(formatWithUnit(1500, "м²", "ru")).toMatch(/^1\s?500 м²$/);
    expect(formatWithUnit(3, "pcs", "en")).toBe("3 pcs");
  });
});

describe("плашка «есть версия на языке браузера»", async () => {
  const { pickOffer } = await import("@/app/(store)/lang-offer");
  const offers = [{ code: "pl" }, { code: "ru" }];
  it("предлагает первый язык браузера, который есть на сайте и стоит выше языка страницы", () => {
    expect(pickOffer(["ru-RU", "en"], "en", offers)?.code).toBe("ru");
    expect(pickOffer(["de", "pl", "ru"], "en", offers)?.code).toBe("pl");
    expect(pickOffer(["en-US", "ru"], "en", offers)).toBeNull(); // английский человеку подходит
    expect(pickOffer(["de", "fr"], "en", offers)).toBeNull(); // таких языков на сайте нет
    expect(pickOffer(["en", "ru"], "ru", [{ code: "en" }, { code: "pl" }])?.code).toBe("en");
  });
  it("текст есть на всех готовых языках", () => {
    for (const [code, t] of Object.entries(BUILTIN)) for (const k of ["lang_offer", "lang_go", "close"] as const) expect(t[k], `${code}.${k}`).toBeTruthy();
    expect(siteStrings("ru").lang_offer).toBe("Эта страница есть на русском");
  });
});
