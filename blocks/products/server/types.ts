export interface Attribute {
  key: string;
  value: string;
}

/** Черновик карточки - ровно schema.json. */
export interface Draft {
  product_id: string | null;
  name: string | null;
  price: number | null;
  currency: string;
  description: string | null;
  sku: string | null;
  weight_kg: number | null;
  attributes: Attribute[];
  category_id: number | null;
}

export type Step = "collect_input" | "clarify" | "draft_review" | "done" | "redirect";

/** Ответ мастера - ровно master.json (+ служебный флаг fallback). */
export interface MasterReply {
  step: Step;
  say: string;
  draft: Draft | null;
  missing_required: string[];
  question_field: string | null;
  fallback?: boolean;
  /** Фото, скачанное по ссылке из сообщения (id в media). Ставится кодом, не моделью. */
  image_id?: string | null;
}

export interface SessionState {
  product_id: string | null;
  current: Draft | null;
  draft: Draft | null;
  clarify_count: number;
  image_id?: string | null;
  messages: { role: "user" | "assistant"; content: string }[];
}

export interface ProductRow {
  id: string;
  name: string;
  price: number;
  currency: string;
  description: string | null;
  sku: string | null;
  weight_kg: number | null;
  attributes: Attribute[];
  category_id: number | null;
  status: "draft" | "published" | "unpublished";
  created_at: string;
  updated_at: string;
}

export function rowToDraft(p: ProductRow): Draft {
  return {
    product_id: p.id,
    name: p.name,
    price: p.price === null ? null : Number(p.price),
    currency: p.currency,
    description: p.description,
    sku: p.sku,
    weight_kg: p.weight_kg === null ? null : Number(p.weight_kg),
    attributes: Array.isArray(p.attributes) ? p.attributes : [],
    category_id: p.category_id,
  };
}

export function emptyDraft(currency: string): Draft {
  return {
    product_id: null,
    name: null,
    price: null,
    currency,
    description: null,
    sku: null,
    weight_kg: null,
    attributes: [],
    category_id: null,
  };
}
