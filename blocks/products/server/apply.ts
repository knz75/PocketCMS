import "server-only";
import { sql } from "@/core/db/pg";
import { defaultCurrency } from "./currency";
import { publish } from "@/core/bus";
import type { ApplyResult } from "@/core/registry/types";
import { normalizeDraft, validateDraft } from "./validate";

/**
 * Применение черновика. Пишет только код и только после валидации.
 * Без product_id - insert + product.created, с product_id - update + product.updated.
 */
export async function apply(body: unknown): Promise<ApplyResult> {
  const { draft: raw } = (body ?? {}) as { draft?: unknown };
  // Фото - отдельно от черновика: черновик заполняет и ИИ, а фото - только человек.
  const hasImage = !!body && typeof body === "object" && "image_id" in body;
  const rawImg = hasImage ? (body as { image_id?: unknown }).image_id : null;
  const imageId = typeof rawImg === "string" && /^[0-9a-f-]{36}$/i.test(rawImg) ? rawImg : null;
  const currency = await defaultCurrency();
  const d = normalizeDraft(raw, currency);

  const errors = await validateDraft(d, currency);
  if (errors.length) return { ok: false, errors };

  if (!d.product_id) {
    const [r] = await sql()`
      insert into products (name, price, currency, description, sku, weight_kg, attributes, category_id, status, image_id)
      values (${d.name!}, ${d.price!}, ${d.currency}, ${d.description}, ${d.sku}, ${d.weight_kg},
              ${sql().json(d.attributes as never)}, ${d.category_id}, 'published', ${imageId})
      returning id`;
    const payload = { id: r.id as string };
    await publish("product.created", payload);
    return { ok: true, id: payload.id, event: { type: "product.created", payload } };
  }

  const r = await sql()`
    update products set
      name = ${d.name!}, price = ${d.price!}, currency = ${d.currency}, description = ${d.description},
      sku = ${d.sku}, weight_kg = ${d.weight_kg}, attributes = ${sql().json(d.attributes as never)},
      category_id = ${d.category_id}, updated_at = now()
    where id = ${d.product_id}`;
  if (r.count && hasImage) await sql()`update products set image_id = ${imageId} where id = ${d.product_id}`;
  if (!r.count) return { ok: false, errors: [{ field: "product_id", message: "Товар не найден" }] };
  const payload = { id: d.product_id };
  await publish("product.updated", payload);
  return { ok: true, id: d.product_id, event: { type: "product.updated", payload } };
}
