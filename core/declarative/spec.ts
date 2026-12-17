// Формат декларативного блока (block.json, format 1).
// Блок - описание, а не программа: ядро само строит по нему хранилище, админку,
// страницы сайта и ИИ-мастер. Код блока не выполняется - поэтому установка безопасна,
// а выключение убирает блок целиком.
import { validate } from "../validator";
import { RESERVED_PATHS } from "../text";
import type { FieldError, Manifest } from "../registry/types";

export const SPEC_FORMAT = 1;

export type FieldType = "text" | "textarea" | "richtext" | "number" | "image" | "file" | "select" | "checkbox" | "date" | "url" | "email" | "phone" | "ref";
export const FIELD_TYPES: FieldType[] = ["text", "textarea", "richtext", "number", "image", "file", "select", "checkbox", "date", "url", "email", "phone", "ref"];

export type StatusColor = "gray" | "blue" | "yellow" | "green" | "red" | "purple";
export const STATUS_COLORS: StatusColor[] = ["gray", "blue", "yellow", "green", "red", "purple"];

/** Типы полей, которые посетитель может заполнить в форме на сайте (без картинок и связей; файл - да: резюме, запрос с PDF). */
export const FORM_TYPES: FieldType[] = ["text", "textarea", "number", "select", "checkbox", "date", "email", "phone", "url", "file"];

/** Форма на сайте: посетитель создаёт запись (заявку, отзыв, запись на приём). */
export interface SpecForm {
  title: string;
  /** Какие поля заполняет посетитель (все обязательные поля блока должны быть здесь) */
  fields: string[];
  button?: string;
  /** Текст после отправки */
  success?: string;
  /** Галочка согласия (например на обработку данных) - без неё форма не отправится */
  consent?: string;
  /** Отдельная страница формы: /zayavka. Без path форма показывается под списком на сайте и в секциях страниц. */
  path?: string;
  menu?: string;
}

/** Итог по связанным записям: "Долг клиента" = сумма цен неоплаченных ремонтов этого клиента. */
export interface SpecTotal {
  key: string;
  label: string;
  op: "count" | "sum";
  /** Блок, где лежат записи (может быть этот же) */
  block: string;
  /** Поле-связь в том блоке, указывающее на запись этого блока */
  link: string;
  /** sum: числовое поле того блока */
  value?: string;
  /** Учитывать только записи в этих статусах */
  stages?: string[];
  /** Учитывать только записи с такими значениями полей: { "paid": false } */
  where?: Record<string, string | number | boolean>;
  suffix?: string;
  /** Показывать на сайте */
  public?: boolean;
}

/** Этап записи: "Принят", "В работе", "Готов". Первый в списке - у новой записи. */
export interface SpecStatus {
  key: string;
  label: string;
  color?: StatusColor;
}

export interface SpecField {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /** Подсказка под полем в админке */
  hint?: string;
  /** select: варианты */
  options?: string[];
  /** text/textarea/richtext: макс. длина; number: макс. значение */
  max?: number;
  /** number: мин. значение */
  min?: number;
  /** number: подпись после числа на сайте ("zł", "м²") */
  suffix?: string;
  /** false - поле только для админки, на сайт не выводится (по умолчанию true) */
  public?: boolean;
  /** ref: id загруженного блока, на запись которого ссылается поле ("clients") */
  ref?: string;
  /** number: метка «мало» в админке, если значение меньше (остаток на складе) */
  warn_below?: number;
}

export interface BlockSpec {
  format: 1;
  id: string;
  title: string;
  version: string;
  description?: string;
  author?: string;
  /** Как называется одна запись и список: "Работа" / "Работы" */
  item: { name: string; plural: string };
  fields: SpecField[];
  /** Поле-название записи (список в админке, заголовок, адрес страницы) */
  title_field: string;
  /** Поле-картинка для карточки (необязательно) */
  image_field?: string;
  /** Порядок: newest - новые сверху, title - по алфавиту, manual - по номеру sort */
  order?: "newest" | "title" | "manual";
  /** Страницы на сайте. Нет site - блок только хранит данные в админке. */
  site?: {
    path: string;
    title: string;
    menu?: string;
    menu_order?: number;
    intro?: string;
    layout?: "grid" | "list";
    /** Какие поля показать на карточке в списке (кроме названия и картинки) */
    card?: string[];
    /** У каждой записи своя страница */
    detail?: boolean;
  };
  /** ИИ-мастер: узкая инструкция. Модель только заполняет черновик по полям. */
  ai?: { instructions: string; example?: string };
  /** Статусы (этапы) записей. Нет - у записей нет статуса. */
  statuses?: SpecStatus[];
  /** Показывать статус на сайте (например "в наличии / продано"). По умолчанию - только в админке. */
  status_public?: boolean;
  form?: SpecForm;
  totals?: SpecTotal[];
  /** Не хранится: подписи вариантов выбора на языке страницы сайта (поле -> оригинал -> перевод) */
  option_labels?: Record<string, Record<string, string>>;
}

const KEY = "^[a-z][a-z0-9_]{0,39}$";
const str = (max: number, min = 1) => ({ type: "string", minLength: min, maxLength: max });

const specSchema = {
  $id: "core://block-spec-1",
  type: "object",
  additionalProperties: false,
  required: ["format", "id", "title", "version", "item", "fields", "title_field"],
  properties: {
    $schema: { type: "string" },
    format: { const: 1 },
    id: { type: "string", pattern: "^[a-z][a-z0-9-]{1,39}$" },
    title: str(60),
    version: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
    description: str(300, 0),
    author: str(100, 0),
    item: {
      type: "object",
      additionalProperties: false,
      required: ["name", "plural"],
      properties: { name: str(40), plural: str(40) },
    },
    fields: {
      type: "array",
      minItems: 1,
      maxItems: 30,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "label", "type"],
        properties: {
          key: { type: "string", pattern: KEY },
          label: str(60),
          type: { enum: FIELD_TYPES },
          required: { type: "boolean" },
          hint: str(200, 0),
          options: { type: "array", minItems: 1, maxItems: 50, items: str(80) },
          max: { type: "number" },
          min: { type: "number" },
          suffix: str(10, 0),
          public: { type: "boolean" },
          ref: { type: "string", pattern: "^[a-z][a-z0-9-]{1,39}$" },
          warn_below: { type: "number" },
        },
      },
    },
    title_field: { type: "string", pattern: KEY },
    image_field: { type: "string", pattern: KEY },
    order: { enum: ["newest", "title", "manual"] },
    site: {
      type: "object",
      additionalProperties: false,
      required: ["path", "title"],
      properties: {
        path: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,39}$" },
        title: str(80),
        menu: str(40, 0),
        menu_order: { type: "integer", minimum: 0, maximum: 1000 },
        intro: str(2000, 0),
        layout: { enum: ["grid", "list"] },
        card: { type: "array", maxItems: 6, items: { type: "string", pattern: KEY } },
        detail: { type: "boolean" },
      },
    },
    ai: {
      type: "object",
      additionalProperties: false,
      required: ["instructions"],
      properties: { instructions: str(3000), example: str(2000, 0) },
    },
    statuses: {
      type: "array",
      minItems: 2,
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "label"],
        properties: { key: { type: "string", pattern: KEY }, label: str(30), color: { enum: STATUS_COLORS } },
      },
    },
    status_public: { type: "boolean" },
    form: {
      type: "object",
      additionalProperties: false,
      required: ["title", "fields"],
      properties: {
        title: str(80),
        fields: { type: "array", minItems: 1, maxItems: 15, items: { type: "string", pattern: KEY } },
        button: str(30, 0),
        success: str(300, 0),
        consent: str(500, 0),
        path: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,39}$" },
        menu: str(40, 0),
      },
    },
    totals: {
      type: "array",
      maxItems: 10,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "label", "op", "block", "link"],
        properties: {
          key: { type: "string", pattern: KEY },
          label: str(60),
          op: { enum: ["count", "sum"] },
          block: { type: "string", pattern: "^[a-z][a-z0-9-]{1,39}$" },
          link: { type: "string", pattern: KEY },
          value: { type: "string", pattern: KEY },
          stages: { type: "array", maxItems: 12, items: { type: "string", pattern: KEY } },
          where: { type: "object", maxProperties: 3, propertyNames: { pattern: KEY }, additionalProperties: { type: ["string", "number", "boolean"] } },
          suffix: str(10, 0),
          public: { type: "boolean" },
        },
      },
    },
  },
};

export type SpecCheck = { ok: true; spec: BlockSpec } | { ok: false; errors: FieldError[] };

/** Проверка описания блока: схема + смысл (ключи уникальны, ссылки на поля существуют...). */
export interface SpecContext {
  /** id встроенных блоков - их нельзя подменить загрузкой */
  takenIds?: string[];
  /** адреса разделов других загруженных блоков */
  takenPaths?: string[];
  /** id установленных загруженных блоков - на них можно ссылаться полем ref. Не задано - не проверяется. */
  knownBlocks?: string[];
  /** Описания известных блоков - для проверки итогов (totals). Блока нет - итог не проверяется, покажет «—». */
  specs?: Record<string, BlockSpec>;
}

/** Адреса на сайте, которые занимает блок: раздел и страница формы. */
export const specPaths = (s: BlockSpec): string[] => [s.site?.path, s.form?.path].filter((p): p is string => !!p);

export function checkSpec(raw: unknown, ctx: SpecContext = {}): SpecCheck {
  const v = validate(specSchema, raw);
  if (!v.ok) return { ok: false, errors: v.errors.map((e) => ({ field: e.field, message: humanSchemaError(e.field, e.message) })) };
  const s = raw as BlockSpec;
  const errors: FieldError[] = [];
  const keys = s.fields.map((f) => f.key);
  const field = (k: string) => s.fields.find((f) => f.key === k);
  const dup = keys.find((k, i) => keys.indexOf(k) !== i);
  if (dup) errors.push({ field: "fields", message: `Поле «${dup}» описано дважды` });
  for (const f of s.fields) {
    if (f.type === "select" && !f.options?.length) errors.push({ field: "fields", message: `У поля «${f.key}» (select) нет вариантов options` });
    if (f.type !== "select" && f.options) errors.push({ field: "fields", message: `options бывают только у select («${f.key}»)` });
    if (f.min !== undefined && f.max !== undefined && f.min > f.max) errors.push({ field: "fields", message: `У поля «${f.key}» min больше max` });
    if (f.type === "ref" && !f.ref) errors.push({ field: "fields", message: `У поля-связи «${f.key}» не указан блок (ref)` });
    if (f.type !== "ref" && f.ref) errors.push({ field: "fields", message: `ref бывает только у поля-связи («${f.key}»)` });
    if (f.type === "ref" && f.ref && f.ref !== s.id && ctx.knownBlocks && !ctx.knownBlocks.includes(f.ref))
      errors.push({ field: "fields", message: `Поле «${f.key}» связано с блоком «${f.ref}», а такого загруженного блока нет - сначала установите его` });
  }
  if (s.statuses) {
    const sk = s.statuses.map((x) => x.key);
    const d = sk.find((k, i) => sk.indexOf(k) !== i);
    if (d) errors.push({ field: "statuses", message: `Статус «${d}» описан дважды` });
  }
  if (s.status_public && !s.statuses) errors.push({ field: "status_public", message: "status_public без списка statuses" });
  for (const f of s.fields) if (f.warn_below !== undefined && f.type !== "number") errors.push({ field: "fields", message: `warn_below бывает только у числа («${f.key}»)` });
  if (s.form) {
    const fk = s.form.fields;
    const d = fk.find((k, i) => fk.indexOf(k) !== i);
    if (d) errors.push({ field: "form", message: `Поле «${d}» в форме дважды` });
    for (const k of fk) {
      const f = field(k);
      if (!f) errors.push({ field: "form", message: `В форме несуществующее поле «${k}»` });
      else if (!FORM_TYPES.includes(f.type)) errors.push({ field: "form", message: `Поле «${f.label}» (${f.type}) посетитель заполнить не может - в форме бывают только текст, число, выбор, галочка, дата, e-mail, телефон, ссылка, файл` });
    }
    for (const f of s.fields) if (f.required && !fk.includes(f.key)) errors.push({ field: "form", message: `Обязательное поле «${f.label}» должно быть в форме - иначе заявку не сохранить` });
    const fp = s.form.path;
    if (fp) {
      if (RESERVED_PATHS.has(fp)) errors.push({ field: "form", message: `Адрес /${fp} занят системой` });
      if (ctx.takenPaths?.includes(fp) || fp === s.site?.path) errors.push({ field: "form", message: `Адрес /${fp} уже занят` });
    }
    if (s.form.menu && !fp) errors.push({ field: "form", message: "Пункт меню формы требует отдельной страницы (form.path)" });
  }
  if (s.totals) {
    const tk = s.totals.map((t) => t.key);
    for (const t of s.totals) {
      if (tk.indexOf(t.key) !== tk.lastIndexOf(t.key) || field(t.key)) errors.push({ field: "totals", message: `Ключ итога «${t.key}» уже занят` });
      if (t.op === "sum" && !t.value) errors.push({ field: "totals", message: `Итог «${t.label}»: для суммы нужно поле value` });
      const src = t.block === s.id ? s : ctx.specs?.[t.block];
      if (!src) continue; // блок ещё не установлен - итог покажет «—»
      const sf = (k: string) => src.fields.find((f) => f.key === k);
      const link = sf(t.link);
      if (!link || link.type !== "ref" || link.ref !== s.id) errors.push({ field: "totals", message: `Итог «${t.label}»: в блоке «${src.title}» нет поля-связи «${t.link}» с этим блоком` });
      if (t.value && sf(t.value)?.type !== "number") errors.push({ field: "totals", message: `Итог «${t.label}»: «${t.value}» должно быть числом в блоке «${src.title}»` });
      for (const st of t.stages ?? []) if (!src.statuses?.some((x) => x.key === st)) errors.push({ field: "totals", message: `Итог «${t.label}»: у блока «${src.title}» нет статуса «${st}»` });
      for (const k of Object.keys(t.where ?? {})) if (!sf(k)) errors.push({ field: "totals", message: `Итог «${t.label}»: в блоке «${src.title}» нет поля «${k}»` });
    }
  }
  const tf = field(s.title_field);
  if (!tf) errors.push({ field: "title_field", message: `Нет поля «${s.title_field}»` });
  else if (tf.type !== "text") errors.push({ field: "title_field", message: "Поле-название должно быть типа text" });
  else if (!tf.required) errors.push({ field: "title_field", message: "Поле-название должно быть обязательным (required: true)" });
  if (s.image_field && field(s.image_field)?.type !== "image") errors.push({ field: "image_field", message: `Поле «${s.image_field}» должно быть типа image` });
  if (s.site) {
    if (RESERVED_PATHS.has(s.site.path)) errors.push({ field: "site", message: `Адрес /${s.site.path} занят системой` });
    if (ctx.takenPaths?.includes(s.site.path)) errors.push({ field: "site", message: `Адрес /${s.site.path} уже занят другим блоком` });
    for (const k of s.site.card ?? []) if (!field(k)) errors.push({ field: "site", message: `В card указано несуществующее поле «${k}»` });
  }
  if (ctx.takenIds?.includes(s.id)) errors.push({ field: "id", message: `Блок «${s.id}» уже есть в CMS и не является загруженным блоком` });
  return errors.length ? { ok: false, errors } : { ok: true, spec: s };
}

function humanSchemaError(field: string, msg: string): string {
  if (msg.includes("additional properties")) return "лишнее свойство - такого в формате блока нет";
  if (msg.startsWith("must have required property")) return "не хватает обязательного свойства " + msg.split("'")[1];
  if (field === "id" && msg.includes("pattern")) return "id - латиница в нижнем регистре, цифры и дефис, 2-40 символов (например my-block)";
  if (field === "version" && msg.includes("pattern")) return "версия в виде 1.0.0";
  if (msg.includes("fewer than 1 characters")) return "не может быть пустым";
  if (msg.includes("more than")) return "слишком длинное значение: " + msg.replace("must NOT have more than", "максимум").replace("characters", "символов").replace("items", "элементов");
  if (msg.includes("must be equal to one of the allowed values")) return "недопустимое значение";
  if (msg.includes("pattern")) return "недопустимые символы (латиница в нижнем регистре, цифры, _ или -)";
  if (msg.startsWith("must be ")) return "неверный тип значения (" + msg.slice(8) + ")";
  return msg;
}

/** События блока: <id>.created / .updated / .deleted (+ .status_changed, если есть статусы). */
export const specEvents = (s: BlockSpec) => ["created", "updated", "deleted", ...(s.statuses ? ["status_changed"] : [])].map((e) => `${s.id}.${e}`);

/** Цвет статуса: заданный или по порядку. */
export const statusColor = (s: BlockSpec, key: string | null): StatusColor => {
  const i = s.statuses?.findIndex((x) => x.key === key) ?? -1;
  return i < 0 ? "gray" : (s.statuses![i].color ?? STATUS_COLORS[(i + 1) % STATUS_COLORS.length]);
};

/** Манифест, который видит остальная система (холст, каталог, сайт). */
export function specToManifest(s: BlockSpec): Manifest {
  return {
    id: s.id,
    title: s.title,
    description: s.description ?? "",
    version: s.version,
    publishes: specEvents(s),
    subscribes: [],
    reads: [],
    store_slots: [],
    ui: s.ai ? "list_form_master" : "list_form",
    ...(s.site || s.form?.path ? { routes: 30 } : {}),
    ...(s.ai ? { ai: { optional: true } } : {}),
  };
}

/** Поля, которые можно показывать на сайте. */
export const publicFields = (s: BlockSpec) => s.fields.filter((f) => f.public !== false);
