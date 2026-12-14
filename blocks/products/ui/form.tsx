"use client";
import { __ } from "@/core/i18n/admin";
import { useEffect, useState } from "react";
import type { FieldError, FormWindowProps } from "@/core/registry/types";
import ImageField from "@/core/ui/image-field";
import { action, call } from "./lib/api";

interface Attr {
  key: string;
  value: string;
}
interface FormState {
  product_id: string | null;
  name: string;
  price: string;
  currency: string;
  description: string;
  sku: string;
  weight_kg: string;
  attributes: Attr[];
  category_id: string;
}
interface Category {
  id: number;
  name: string;
}

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

function fromDraft(d: Record<string, unknown>, currency: string): FormState {
  return {
    product_id: (d.product_id as string) ?? null,
    name: s(d.name),
    price: s(d.price),
    currency: s(d.currency) || currency,
    description: s(d.description),
    sku: s(d.sku),
    weight_kg: s(d.weight_kg),
    attributes: Array.isArray(d.attributes) ? (d.attributes as Attr[]).map((a) => ({ key: s(a.key), value: s(a.value) })) : [],
    category_id: s(d.category_id),
  };
}

const empty = (currency: string): FormState => fromDraft({}, currency);

export default function ProductForm({ blockId, itemId, draft, draftVersion, onApplied, onNew }: FormWindowProps) {
  const [meta, setMeta] = useState<{ currency: string; categories: Category[] }>({ currency: "", categories: [] });
  const [f, setF] = useState<FormState>(empty(""));
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [newCat, setNewCat] = useState("");
  const [imageId, setImageId] = useState<string | null>(null);

  useEffect(() => {
    action<{ currency: string; categories: Category[] }>(blockId, "meta").then((m) => {
      setMeta(m);
      setF((cur) => (cur.currency ? cur : { ...cur, currency: m.currency }));
    });
  }, [blockId]);

  // Открыли товар из списка (или "новый") - грузим значения из базы.
  useEffect(() => {
    setErrors([]);
    setNote(null);
    if (!itemId) {
      setF(empty(meta.currency));
      setImageId(null);
      return;
    }
    action<{ draft: Record<string, unknown>; image_id: string | null }>(blockId, "get", { id: itemId })
      .then((r) => (setF(fromDraft(r.draft, meta.currency)), setImageId(r.image_id)))
      .catch((e) => setNote(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blockId, itemId]);

  // Черновик от мастера.
  useEffect(() => {
    if (draftVersion > 0 && draft) {
      setF(fromDraft(draft as Record<string, unknown>, meta.currency));
      const img = (draft as Record<string, unknown>)._image_id;
      if (typeof img === "string") setImageId(img);
      setErrors([]);
      setNote(__("Поля заполнены мастером. Проверь и нажми «Применить»."));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftVersion]);

  const err = (field: string) => errors.find((e) => e.field === field)?.message;
  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors([]);
    setNote(null);
    try {
      const res = await call<{ ok: boolean; id?: string; errors?: FieldError[] }>(`/api/blocks/${blockId}/apply`, { draft: f, image_id: imageId });
      if (res.ok && res.id) {
        const msg = f.product_id ? __("Изменения сохранены.") : __("Товар создан и опубликован.");
        onApplied(res.id);
        setF(empty(meta.currency));
        setImageId(null);
        setTimeout(() => setNote(msg), 0);
      } else setErrors(res.errors ?? [{ field: "_", message: __("Ошибка") }]);
    } catch (e) {
      setErrors([{ field: "_", message: (e as Error).message }]);
    } finally {
      setSaving(false);
    }
  }

  async function addCategory() {
    try {
      const c = await action<Category>(blockId, "add_category", { name: newCat });
      setMeta({ ...meta, categories: [...meta.categories, c] });
      setF({ ...f, category_id: String(c.id) });
      setNewCat("");
    } catch (e) {
      setNote((e as Error).message);
    }
  }

  const attrs = f.attributes;
  const setAttr = (i: number, k: keyof Attr, v: string) => setF({ ...f, attributes: attrs.map((a, j) => (j === i ? { ...a, [k]: v } : a)) });

  return (
    <form className="pf" onSubmit={submit}>
      <div className="pf-head">
        <strong>{f.product_id ? __("Редактирование товара") : __("Новый товар")}</strong>
        {f.product_id && (
          <button type="button" className="btn sm" onClick={onNew}>
            {__("Новый")}
          </button>
        )}
      </div>

      <ImageField label={__("Фото")} value={imageId} onChange={setImageId} />
      <Field label={__("Название *")} error={err("name")}>
        <input value={f.name} onChange={set("name")} maxLength={200} />
      </Field>
      <div className="row2">
        <Field label={__("Цена *")} error={err("price")}>
          <input value={f.price} onChange={set("price")} inputMode="decimal" />
        </Field>
        <Field label={__("Валюта")} error={err("currency")}>
          <input value={f.currency} onChange={set("currency")} />
        </Field>
      </div>
      <Field label={__("Описание")} error={err("description")}>
        <textarea value={f.description} onChange={set("description")} rows={4} maxLength={5000} />
      </Field>
      <div className="row2">
        <Field label={__("Артикул (SKU)")} error={err("sku")}>
          <input value={f.sku} onChange={set("sku")} />
        </Field>
        <Field label={__("Вес, кг")} error={err("weight_kg")}>
          <input value={f.weight_kg} onChange={set("weight_kg")} inputMode="decimal" />
        </Field>
      </div>
      <Field label={__("Категория")} error={err("category_id")}>
        <div className="row-inline">
          <select value={f.category_id} onChange={set("category_id")}>
            <option value="">{__("— без категории —")}</option>
            {meta.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input placeholder={__("новая категория")} value={newCat} onChange={(e) => setNewCat(e.target.value)} />
          <button type="button" className="btn sm" disabled={!newCat.trim()} onClick={addCategory}>
            +
          </button>
        </div>
      </Field>
      <Field label={__("Характеристики")} error={err("attributes")}>
        <div className="attrs">
          {attrs.map((a, i) => (
            <div className="row-inline" key={i}>
              <input placeholder={__("ключ")} value={a.key} onChange={(e) => setAttr(i, "key", e.target.value)} />
              <input placeholder={__("значение")} value={a.value} onChange={(e) => setAttr(i, "value", e.target.value)} />
              <button type="button" className="btn sm" onClick={() => setF({ ...f, attributes: attrs.filter((_, j) => j !== i) })}>
                ×
              </button>
            </div>
          ))}
          <button type="button" className="btn sm" onClick={() => setF({ ...f, attributes: [...attrs, { key: "", value: "" }] })}>
            {__("+ характеристика")}
          </button>
        </div>
      </Field>

      {err("_") && <div className="err">{err("_")}</div>}
      {err("product_id") && <div className="err">{err("product_id")}</div>}
      {note && <div className="note">{note}</div>}
      <button className="btn primary" disabled={saving}>
        {saving ? __("Сохраняю…") : __("Применить")}
      </button>
    </form>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className={`field ${error ? "has-err" : ""}`}>
      <span>{label}</span>
      {children}
      {error && <em>{error}</em>}
    </label>
  );
}
