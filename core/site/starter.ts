import "server-only";
import { sql } from "../db/pg";

/**
 * Стартовые страницы (Главная и Контакты из миграций) создаются по-русски до того, как известен язык сайта.
 * Шаг установки «Ваш сайт» вызывает localizeStarter: нетронутые тексты-примеры переводятся на язык сайта
 * (русский - как есть, любой другой - английский: понятнее большинству, владелец всё равно заменит текст).
 * Меняются только строки, совпадающие с заготовкой целиком, - свои тексты владельца не трогаются.
 */
const PAIRS: [ru: string, en: string][] = [
  ["Главная", "Home"],
  ["Контакты", "Contacts"],
  ["Коротко: о чём этот сайт и для кого. Это пример - поменяйте текст в админке, раздел «Страницы».", "In short: what this site is about and who it is for. This is a sample - change the text in the admin, “Pages” section."],
  ["Подробнее", "Learn more"],
  ["Главное коротко", "The essentials"],
  ["Короткое пояснение в одно-два предложения.", "A short explanation in a sentence or two."],
  ["Первое", "First"],
  ["Второе", "Second"],
  ["Третье", "Third"],
  ["Заголовок рассказа", "Story title"],
  ["Здесь рассказ, история или описание. Рядом - фото: загрузите его в настройках секции.", "A story, history or description goes here. Next to it, a photo: upload it in the section settings."],
  ["Вопросы и ответы", "Questions and answers"],
  ["Первый вопрос?", "First question?"],
  ["Второй вопрос?", "Second question?"],
  ["Ответ на вопрос.", "The answer to the question."],
  ["Как с нами связаться.", "How to reach us."],
  ["Остались вопросы?", "Any questions?"],
  ["Напишите - ответим.", "Write to us and we will reply."],
  ["Связаться", "Contact us"],
  ["Свяжитесь с нами", "Get in touch"],
  ["Ответим в течение часа в рабочее время.", "We reply within an hour during business hours."],
];
const SAMPLE_TITLES = new Set(["Заголовок", "Title"]);

/** Перевод одной строки заготовки; чужая строка возвращается как есть. */
export function starterText(s: string, toRu: boolean): string {
  for (const [ru, en] of PAIRS) if (s === (toRu ? en : ru)) return toRu ? ru : en;
  return s;
}

function walk(v: unknown, toRu: boolean): unknown {
  if (typeof v === "string") return starterText(v, toRu);
  if (Array.isArray(v)) return v.map((x) => walk(x, toRu));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "type" || k === "variant" || k === "scheme" || k.endsWith("_href") ? x : walk(x, toRu)]));
  return v;
}

/** Секции стартовой страницы на нужном языке; заголовок-пример первой секции - название сайта. */
export function localizeSections(sections: unknown, toRu: boolean, projectName: string): unknown {
  if (!Array.isArray(sections)) return sections;
  return sections.map((s, i) => {
    const out = walk(s, toRu) as Record<string, unknown>;
    if (i === 0 && out && out.type === "hero" && typeof out.title === "string" && SAMPLE_TITLES.has(out.title) && projectName) out.title = projectName;
    return out;
  });
}

export async function localizeStarter(language: string, projectName: string): Promise<void> {
  const toRu = language === "ru";
  const rows = await sql()`select id, title, sections from pages where slug in ('home', 'contacts')`.catch(() => []);
  for (const p of rows) {
    const title = starterText(p.title as string, toRu);
    const sections = localizeSections(p.sections, toRu, projectName);
    await sql()`update pages set title = ${title}, sections = ${sql().json(sections as never)}, updated_at = now() where id = ${p.id as string}`;
  }
}
