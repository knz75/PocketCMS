import "server-only";
import { sql } from "@/core/db/pg";
import { defaultCurrency } from "./currency";
import { publish } from "@/core/bus";
import { rowToDraft, type ProductRow } from "./types";
import { batchParse, batchSave } from "./batch";

type Body = Record<string, unknown>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (b: unknown) => {
  const v = (b as Body)?.id;
  if (typeof v !== "string" || !UUID.test(v)) throw new Error("Некорректный id");
  return v;
};

/** Действия UI списка и формы. Обычные кнопки, без ИИ. */
export const actions = {
  async list() {
    return sql()`
      select id, name, price, currency, status, updated_at
      from products order by created_at desc`;
  },

  async get(body: unknown) {
    const [p] = await sql()`select * from products where id = ${id(body)}`;
    if (!p) throw new Error("Товар не найден");
    return { draft: rowToDraft(p as unknown as ProductRow), status: p.status, image_id: p.image_id ?? null };
  },

  async set_status(body: unknown) {
    const status = (body as Body)?.status;
    if (status !== "published" && status !== "unpublished") throw new Error("Некорректный статус");
    const pid = id(body);
    const r = await sql()`update products set status = ${status}, updated_at = now() where id = ${pid}`;
    if (!r.count) throw new Error("Товар не найден");
    await publish("product.updated", { id: pid, status });
    return { ok: true };
  },

  async delete(body: unknown) {
    const pid = id(body);
    const r = await sql()`delete from products where id = ${pid}`;
    if (!r.count) throw new Error("Товар не найден");
    await publish("product.deleted", { id: pid });
    return { ok: true };
  },

  async meta() {
    const [currency, categories] = await Promise.all([defaultCurrency(), sql()`select id, name from categories order by name`]);
    return { currency, categories };
  },

  /** Несколько товаров сразу: ИИ раскладывает список по карточкам (ничего не пишет). */
  batch_parse: batchParse,
  /** Добавить проверенные человеком карточки. */
  batch_save: batchSave,

  async add_category(body: unknown) {
    const name = String((body as Body)?.name ?? "").trim();
    if (!name || name.length > 100) throw new Error("Название категории: 1-100 символов");
    const [c] = await sql()`insert into categories (name) values (${name}) returning id, name`;
    return c;
  },
};
