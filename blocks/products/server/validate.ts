import "server-only";
import { validate } from "@/core/validator";
import { sql } from "@/core/db/pg";
import type { FieldError } from "@/core/registry/types";
import { productSchema } from "./schemas";
import type { Draft } from "./types";

function clean(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const t = s.trim();
  return t ? t : null;
}

/** Нормализует ввод формы: пустые строки -> null, числа из строк, пустые атрибуты - вон. */
export function normalizeDraft(input: unknown, currency: string): Draft {
  const d = (input ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (v === "" || v === null || v === undefined ? null : typeof v === "number" ? v : Number(String(v).replace(",", ".")));
  const cat = d.category_id === "" || d.category_id === null || d.category_id === undefined ? null : Number(d.category_id);
  return {
    product_id: clean(d.product_id),
    name: clean(d.name),
    price: num(d.price),
    currency: clean(d.currency) ?? currency,
    description: clean(d.description),
    sku: clean(d.sku),
    weight_kg: num(d.weight_kg),
    attributes: Array.isArray(d.attributes)
      ? d.attributes
          .map((a) => ({ key: String(a?.key ?? "").trim(), value: String(a?.value ?? "").trim() }))
          .filter((a) => a.key && a.value)
      : [],
    category_id: cat,
  };
}

/** Валидатор кода: типы по schema.json + правила ТЗ. */
export async function validateDraft(d: Draft, currency: string): Promise<FieldError[]> {
  const types = validate(productSchema, d);
  if (!types.ok) return types.errors;

  const errors: FieldError[] = [];
  if (!d.name || d.name.length < 1 || d.name.length > 200) errors.push({ field: "name", message: "Название: от 1 до 200 символов" });
  if (d.price === null || !Number.isFinite(d.price) || d.price <= 0) errors.push({ field: "price", message: "Цена должна быть больше 0" });
  if (d.currency !== currency) errors.push({ field: "currency", message: `Валюта должна быть ${currency} (из настроек)` });
  if (d.description && d.description.length > 5000) errors.push({ field: "description", message: "Описание: до 5000 символов" });
  if (d.weight_kg !== null && (!Number.isFinite(d.weight_kg) || d.weight_kg < 0)) errors.push({ field: "weight_kg", message: "Вес не может быть отрицательным" });
  if (d.product_id !== null && !/^[0-9a-f-]{36}$/i.test(d.product_id)) errors.push({ field: "product_id", message: "Некорректный id товара" });
  if (d.category_id !== null) {
    const [c] = Number.isInteger(d.category_id) ? await sql()`select id from categories where id = ${d.category_id}` : [];
    if (!c) errors.push({ field: "category_id", message: "Такой категории нет" });
  }
  return errors;
}
