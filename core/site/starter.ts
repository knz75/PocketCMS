import "server-only";
import { sql } from "../db/pg";

/**
 * Стартовые страницы (Главная и Контакты из миграций) создаются по-русски до того, как известен язык сайта.
 * Шаг установки «Ваш сайт» вызывает localizeStarter: нетронутые тексты-примеры переводятся на язык сайта
 * (русский, польский - на них; любой другой - английский: понятнее большинству, владелец всё равно заменит текст).
 * Меняются только строки, совпадающие с заготовкой целиком, - свои тексты владельца не трогаются.
 */
/** Заготовки на русском, английском и польском (в том же порядке). */
const ROWS: { ru: string; en: string; pl: string }[] = [
  { ru: "Главная", en: "Home", pl: "Strona główna" },
  { ru: "Контакты", en: "Contacts", pl: "Kontakt" },
  { ru: "Коротко: о чём этот сайт и для кого. Это пример - поменяйте текст в админке, раздел «Страницы».", en: "In short: what this site is about and who it is for. This is a sample - change the text in the admin, “Pages” section.", pl: "W skrócie: o czym jest ta strona i dla kogo. To przykład - zmień tekst w panelu, sekcja „Strony”." },
  { ru: "Подробнее", en: "Learn more", pl: "Więcej" },
  { ru: "Главное коротко", en: "The essentials", pl: "Najważniejsze w skrócie" },
  { ru: "Короткое пояснение в одно-два предложения.", en: "A short explanation in a sentence or two.", pl: "Krótkie wyjaśnienie w jednym-dwóch zdaniach." },
  { ru: "Первое", en: "First", pl: "Pierwsze" },
  { ru: "Второе", en: "Second", pl: "Drugie" },
  { ru: "Третье", en: "Third", pl: "Trzecie" },
  { ru: "Заголовок рассказа", en: "Story title", pl: "Tytuł opowieści" },
  { ru: "Здесь рассказ, история или описание. Рядом - фото: загрузите его в настройках секции.", en: "A story, history or description goes here. Next to it, a photo: upload it in the section settings.", pl: "Tu jest opowieść, historia lub opis. Obok - zdjęcie: wgraj je w ustawieniach sekcji." },
  { ru: "Вопросы и ответы", en: "Questions and answers", pl: "Pytania i odpowiedzi" },
  { ru: "Первый вопрос?", en: "First question?", pl: "Pierwsze pytanie?" },
  { ru: "Второй вопрос?", en: "Second question?", pl: "Drugie pytanie?" },
  { ru: "Ответ на вопрос.", en: "The answer to the question.", pl: "Odpowiedź na pytanie." },
  { ru: "Как с нами связаться.", en: "How to reach us.", pl: "Jak się z nami skontaktować." },
  { ru: "Остались вопросы?", en: "Any questions?", pl: "Masz pytania?" },
  { ru: "Напишите - ответим.", en: "Write to us and we will reply.", pl: "Napisz - odpowiemy." },
  { ru: "Связаться", en: "Contact us", pl: "Skontaktuj się" },
  { ru: "Свяжитесь с нами", en: "Get in touch", pl: "Skontaktuj się z nami" },
  { ru: "Ответим в течение часа в рабочее время.", en: "We reply within an hour during business hours.", pl: "Odpowiadamy w ciągu godziny w godzinach pracy." },
];
const SAMPLE_TITLES = new Set(["Заголовок", "Title", "Nagłówek"]);
type StarterLang = "ru" | "en" | "pl";
const langOf = (l: string): StarterLang => (l === "ru" || l === "pl" ? l : "en");

/** Перевод одной строки заготовки; чужая строка возвращается как есть. */
export function starterText(s: string, lang: string): string {
  const to = langOf(lang);
  for (const r of ROWS) if (s === r.ru || s === r.en || s === r.pl) return r[to];
  return s;
}

function walk(v: unknown, lang: string): unknown {
  if (typeof v === "string") return starterText(v, lang);
  if (Array.isArray(v)) return v.map((x) => walk(x, lang));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "type" || k === "variant" || k === "scheme" || k.endsWith("_href") ? x : walk(x, lang)]));
  return v;
}

/** Секции стартовой страницы на нужном языке; заголовок-пример первой секции - название сайта. */
export function localizeSections(sections: unknown, lang: string, projectName: string): unknown {
  if (!Array.isArray(sections)) return sections;
  return sections.map((s, i) => {
    const out = walk(s, lang) as Record<string, unknown>;
    if (i === 0 && out && out.type === "hero" && typeof out.title === "string" && SAMPLE_TITLES.has(out.title) && projectName) out.title = projectName;
    return out;
  });
}

export async function localizeStarter(language: string, projectName: string): Promise<void> {
  const rows = await sql()`select id, title, sections from pages where slug in ('home', 'contacts')`.catch(() => []);
  for (const p of rows) {
    const title = starterText(p.title as string, language);
    const sections = localizeSections(p.sections, language, projectName);
    await sql()`update pages set title = ${title}, sections = ${sql().json(sections as never)}, updated_at = now() where id = ${p.id as string}`;
  }
}
