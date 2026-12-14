// Деньги и валюты для любого сайта. Список валют и правила записи цены берутся из Intl
// (встроены в Node и браузер): «1 234,50 zł», «$1,234.50», «¥1,235», «1.234,50 €».
// Работает и на сервере, и в браузере.

/** Все валюты ISO 4217, которые знает Intl. */
export function allCurrencies(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("currency");
  } catch {
    return ["USD", "EUR", "GBP", "PLN", "UAH", "CZK", "JPY", "CNY", "INR", "BRL", "TRY", "CAD", "AUD", "CHF", "SEK", "NOK", "DKK"];
  }
}

export const isCurrency = (c: unknown): c is string => typeof c === "string" && /^[A-Z]{3}$/.test(c) && allCurrencies().includes(c);

/** Название валюты на языке lang: «польский злотый», «US Dollar». */
export function currencyName(code: string, lang = "ru"): string {
  try {
    return new Intl.DisplayNames([lang], { type: "currency" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Знаков после запятой у валюты: USD 2, JPY 0, KWD 3. */
export function currencyDigits(code: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** Языковой тег для Intl: «uk» -> «uk», неизвестный -> «en». */
export function locale(lang: string): string {
  try {
    return Intl.NumberFormat.supportedLocalesOf([lang]).length ? lang : "en";
  } catch {
    return "en";
  }
}

/** Цена числом (в обычных единицах: 12.5) -> «12,50 zł» по правилам языка сайта. */
export function formatPrice(value: number, code: string, lang = "ru"): string {
  const digits = currencyDigits(code);
  const whole = Number.isInteger(value);
  try {
    return new Intl.NumberFormat(locale(lang), {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: whole ? 0 : digits,
      maximumFractionDigits: digits,
    }).format(value);
  } catch {
    return `${value} ${code}`;
  }
}

/** Сумма в сотых (так хранит модуль оплат) -> «12,50 zł». */
export const formatMinor = (minor: number, code: string, lang = "ru") => formatPrice(minor / 100, code, lang);

/**
 * Сумма в сотых -> в единицах платёжной системы (Stripe): JPY 1235 (без сотых), USD 1250, KWD 12500.
 * Внутри CMS суммы всегда в сотых; у валют без копеек они кратны 100 (см. roundMinor).
 */
export function providerAmount(minor: number, code: string): number {
  const d = currencyDigits(code);
  return Math.round(minor * 10 ** (d - 2));
}

/** Округлить сумму в сотых до точности валюты: у JPY - до целых. */
export function roundMinor(minor: number, code: string): number {
  const d = currencyDigits(code);
  if (d >= 2) return minor;
  const step = 10 ** (2 - d);
  return Math.round(minor / step) * step;
}

/** Обычное число по правилам языка: 1 234,5 / 1,234.5. */
export function formatNumber(n: number, lang = "ru"): string {
  return n.toLocaleString(locale(lang), { maximumFractionDigits: 2 });
}

// Символ валюты в подписи поля («Цена, $») -> код, чтобы цена писалась по правилам языка: «$12», «12 $», «12,50 zł».
const SYMBOL_CODE: Record<string, string> = { "$": "USD", "€": "EUR", "£": "GBP", "₽": "RUB", "₴": "UAH", "zł": "PLN", "¥": "JPY", "₹": "INR", "₺": "TRY", "₸": "KZT", "Kč": "CZK", "₾": "GEL", "₪": "ILS", "₩": "KRW" };

/** Число с единицей поля: валюта - как цена по правилам языка, остальное - «12,5 м²». */
export function formatWithUnit(n: number, unit: string, lang = "ru"): string {
  const u = unit.trim();
  const code = /^[A-Z]{3}$/.test(u) ? u : SYMBOL_CODE[u];
  if (code) {
    try {
      new Intl.NumberFormat("en", { style: "currency", currency: code });
      return formatPrice(n, code, lang);
    } catch {
      /* не валюта - как обычная единица */
    }
  }
  return `${formatNumber(n, lang)} ${u}`;
}

/** Дата по правилам языка сайта. */
export function formatDate(iso: string, lang = "ru"): string {
  const d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso);
  return d.toLocaleDateString(locale(lang));
}
