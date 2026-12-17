import "server-only";
/**
 * Реестр возможностей ядра: одно место, где записано, что CMS умеет и чего не умеет.
 * Отсюда берут знания все ИИ-помощники (проектировщик, конструктор блоков), поэтому
 * они не обещают человеку то, чего нет, и не прячут то, что есть (например, оплату).
 *
 * Списки здесь не придуманы отдельно, а собраны из тех же констант, по которым ядро
 * проверяет описания блоков: типы полей, виды секций, события уведомлений. Тест следит,
 * чтобы реестр не разошёлся с ними.
 */
import { FIELD_TYPES, FORM_TYPES, type FieldType } from "./declarative/spec";
import { SECTION_TYPES, type SectionType } from "./sections";
import { RULE_EVENTS, type RuleEvent } from "./notify/rules";

export interface Capability {
  key: string;
  /** Коротко, для человека и для ИИ */
  about: string;
}

/** Что про поле нужно знать ИИ и человеку. */
const FIELD_ABOUT: Record<FieldType, string> = {
  text: "строка до 200 символов",
  textarea: "обычный текст",
  richtext: "текст с абзацами, подзаголовками, списками",
  number: "число (min/max, единица suffix: zł, м², мин)",
  image: "картинка (JPG, PNG, WEBP, GIF)",
  file: "файл до 10 МБ: PDF, Word, Excel, CSV, текст, ZIP (скачивается по ссылке; посетитель может приложить в форме)",
  select: "выбор из списка вариантов (до 50)",
  checkbox: "да / нет",
  date: "дата",
  url: "ссылка",
  email: "e-mail",
  phone: "телефон",
  ref: "связь с ОДНОЙ записью другого блока или этого же (заказ → клиент, сотрудник → руководитель)",
};

/** Секции, которые умеет ставить проектировщик главной (остальные человек добавляет в редакторе страниц). */
export const DESIGNER_SECTIONS: SectionType[] = ["hero", "text", "records", "form", "button"];
/** События, о которых проектировщик может сразу завести уведомления. */
export const DESIGNER_EVENTS: RuleEvent[] = ["created_site", "created", "status_changed"];

/** Ограничения формата блока - те же числа, что в проверке описания (spec.ts). */
export const LIMITS = {
  fields: 30,
  statuses: 12,
  form_fields: 15,
  totals: 10,
  card_fields: 6,
  select_options: 50,
  plan_blocks: 8,
  plan_notify: 4,
  records_section: 24,
};

/** Чего ядро не умеет. Просят такое - ИИ честно говорит и предлагает ближайшее. */
export const MISSING: Capability[] = [
  { key: "cart", about: "корзина и оформление заказа из нескольких товаров (есть оплата одной ссылкой или предоплата после формы)" },
  { key: "accounts", about: "регистрация и личный кабинет посетителей сайта (есть формы без входа)" },
  { key: "client_messages", about: "SMS и массовые рассылки клиентам (есть письмо клиенту на e-mail из записи по правилу)" },
  { key: "booking_slots", about: "запись на свободное время с календарём занятости (есть форма заявки с полем-датой и статусы)" },
  { key: "formulas", about: "формулы внутри записи (есть итоги: сумма и количество связанных записей)" },
  { key: "many_to_many", about: "связь с несколькими записями в одном поле (одно поле-связь = одна запись; несколько - через отдельный блок-связку)" },
  { key: "custom_code", about: "свой код и свой дизайн блока (вид задаёт тема в «Оформлении»)" },
];

export interface CapabilityState {
  /** Блок «Оплата» включён */
  payments: boolean;
  /** Подключённые способы оплаты */
  payMethods: string[];
  /** Подключённые каналы уведомлений владельцу */
  channels: string[];
}

export interface Capabilities {
  fields: (Capability & { type: FieldType; form: boolean })[];
  relations: string[];
  statuses: string;
  totals: string;
  forms: string;
  site: string;
  ai: string;
  data: string;
  sections: (Capability & { type: SectionType; designer: boolean })[];
  events: (Capability & { event: RuleEvent; designer: boolean })[];
  notify: string;
  payments: { available: boolean; about: string };
  limits: typeof LIMITS;
  missing: Capability[];
}

/** Возможности CMS при данном состоянии сайта (оплата включена или нет и т.п.). */
export function describeCapabilities(st: CapabilityState): Capabilities {
  return {
    fields: FIELD_TYPES.map((t) => ({ key: t, type: t, about: FIELD_ABOUT[t], form: FORM_TYPES.includes(t) })),
    relations: [
      "поле ref - связь с записью другого блока или этого же; у связанной записи видно, кто на неё ссылается",
      "запись, на которую ссылаются, нельзя удалить, пока связь не убрана; блок тоже",
      "ИИ-помощник при заполнении сам выбирает связанную запись по названию",
    ],
    statuses: `статусы - этапы записи (до ${LIMITS.statuses}), первый - у новой записи; можно показывать посетителям`,
    totals: `итоги (до ${LIMITS.totals}) - сумма числового поля или количество связанных записей, с отбором по статусам и по значению поля (у клиента «Долг» = сумма неоплаченных заказов)`,
    forms: `форма на сайте - посетитель сам создаёт запись (заявка, запись, отзыв): до ${LIMITS.form_fields} полей простых типов, галочка согласия, своя страница и пункт меню; запись приходит черновиком`,
    site: `страница-список раздела (плиткой или строками, до ${LIMITS.card_fields} полей на карточке), своя страница у каждой записи, пункт меню; запись можно показать на сайте и убрать с него по расписанию (дата и время); или блок только для админки. Сайт может быть на нескольких языках: основной + до 10 других (/en/..., переключатель в шапке); страницы, тексты записей, подписи блоков и данные сайта переводятся в разделе «Переводы» (вручную или ИИ), непереведённое показывается на основном языке; адреса страниц одинаковые на всех языках, цены и валюта общие`,
    ai: "ИИ-помощник заполняет записи из текста, ссылки на страницу (с фото), голоса и вложений (скриншот, фото, PDF, Excel, Word, CSV, ZIP); проектировщику и конструктору блоков тоже можно приложить скриншот или таблицу-образец; есть ИИ для оформления, для перевода надписей и текстов сайта на другие языки",
    data: "импорт записей из таблицы Excel (.xlsx) или CSV - чужие названия колонок сопоставляет ИИ; выгрузка в Excel; поле «файл» (PDF, Excel, Word, ZIP до 10 МБ, в том числе из формы сайта); резервные копии всего сайта; история изменений записей, страниц, оформления и блоков с кнопкой «Вернуть»; метка «мало» у числа (warn_below)",
    sections: SECTION_TYPES.map((d) => ({ key: d.type, type: d.type, about: `${d.label} - ${d.hint}`, designer: DESIGNER_SECTIONS.includes(d.type) })),
    events: RULE_EVENTS.map((e) => ({ key: e.key, event: e.key, about: e.label, designer: DESIGNER_EVENTS.includes(e.key) })),
    notify:
      "правила «событие → действие» (раздел «Правила»): сообщение владельцу в Telegram или на почту, письмо клиенту на e-mail из записи, сменить статус, заполнить поле, шаг ИИ (прочитать запись и её файлы и заполнить отмеченные поля: разобрать, классифицировать), отправить запись во внешний сервис (исходящий вебхук); любое действие можно выполнить сразу или с задержкой (через часы или дни после события); напоминания по дате и о записи, которая долго в одном статусе. Раздел «Подключения»: входящая почта (IMAP - каждое письмо становится записью, вложения - в поля «файл») и входящий вебхук (другие сервисы присылают записи)" +
      (st.channels.length ? ` (подключено: ${st.channels.join(", ")})` : " (каналы пока не подключены - настраиваются в «Правилах»)"),
    payments: {
      available: st.payments,
      about: st.payments
        ? `оплата есть: ссылка на оплату по любой записи (сумма из числового поля), предоплата после формы на сайте, после оплаты запись сама отмечается галочкой или переходит в статус. Способы: PayPal, перевод/BLIK по телефону, Stripe (карты, BLIK, Przelewy24)${st.payMethods.length ? ` - подключено: ${st.payMethods.join(", ")}` : " - пока ни один не подключён"}. Настраивается в разделе «Оплата» (там свой ИИ-помощник). Блоку, где берут деньги, нужны числовое поле с суммой и галочка «оплачено» или статус «Оплачен».`
        : "оплата - отдельный блок «Оплата» (PayPal, перевод/BLIK, Stripe), сейчас выключен: его включают в «Каталоге блоков». Блоку, где берут деньги, всё равно стоит дать числовое поле с суммой и галочку «оплачено» - тогда оплату можно будет подключить потом.",
    },
    limits: LIMITS,
    missing: MISSING,
  };
}

/** Текст для подсказки ИИ: что CMS умеет и чего нет. Один и тот же для всех помощников. */
export function capabilitiesPrompt(c: Capabilities): string {
  return [
    "ЧТО УМЕЕТ CMS (справочник ядра; не обещай ничего сверх этого)",
    `- Поля записи: ${c.fields.map((f) => `${f.type} - ${f.about}`).join("; ")}. В форме посетителя - только ${c.fields.filter((f) => f.form).map((f) => f.type).join(", ")}. Не больше ${c.limits.fields} полей.`,
    ...c.relations.map((r) => `- ${r}`),
    `- ${c.statuses}.`,
    `- ${c.totals}.`,
    `- ${c.forms}.`,
    `- ${c.site}.`,
    `- ${c.ai}.`,
    `- ${c.data}.`,
    `- Автоматизация: ${c.notify}. События: ${c.events.map((e) => `${e.event} - ${e.about}`).join("; ")}.`,
    `- Оплата: ${c.payments.about}`,
    `- Страницы сайта собираются из секций: ${c.sections.map((s) => `${s.type} (${s.about})`).join("; ")}.`,
    "",
    "ЧЕГО CMS НЕ УМЕЕТ (просят - скажи честно и сделай ближайшее, что есть):",
    ...c.missing.map((m) => `- ${m.about}`),
  ].join("\n");
}

/** Возможности при текущем состоянии сайта (включена ли оплата, что подключено). */
export async function currentCapabilities(): Promise<Capabilities> {
  const [{ methodsInfo }, { channelsInfo }] = await Promise.all([import("./payments"), import("./notify/channels")]);
  const [m, ch] = await Promise.all([methodsInfo().catch(() => null), channelsInfo().catch(() => null)]);
  const payMethods = m ? [m.paypal && "PayPal", m.transfer && "перевод/BLIK", m.stripe && "Stripe"].filter((x): x is string => !!x) : [];
  const channels = ch ? [ch.telegram.connected && ch.telegram.chat && "Telegram", ch.email.connected && "почта"].filter((x): x is string => !!x) : [];
  return describeCapabilities({ payments: !!m?.active, payMethods, channels });
}
