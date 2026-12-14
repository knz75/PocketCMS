// Общие текстовые утилиты ядра.
const TR: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n",
  о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "",
  э: "e", ю: "yu", я: "ya", є: "e", і: "i", ї: "i", ґ: "g", ą: "a", ć: "c", ę: "e", ł: "l", ń: "n", ó: "o", ś: "s", ź: "z", ż: "z",
};

/** Адрес из названия: "Навес 3x5" -> "naves-3x5". */
export function slugify(s: string): string {
  return s
    .toLowerCase()
    .split("")
    .map((c) => TR[c] ?? c)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Первые адреса сайта, которые заняты системой. */
export const RESERVED_PATHS = new Set(["admin", "api", "install", "login", "logout", "media", "files", "_next", "catalog", "pay", "favicon.ico", "robots.txt", "sitemap.xml"]);
