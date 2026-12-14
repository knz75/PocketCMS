import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { LlmDriver, LlmFormat } from "./presets";

export type ChatMessage = { role: "user" | "assistant"; content: string };

export interface DriverConn {
  driver: LlmDriver;
  base_url: string;
  model: string;
  api_key: string | null;
}

export interface DriverRequest {
  system: string;
  messages: ChatMessage[];
  schema: object;
  format: LlmFormat;
  /** Картинки к последнему сообщению пользователя (скриншот сайта для ИИ-помощника темы) */
  images?: LlmImage[];
}

export interface LlmImage {
  media_type: "image/jpeg" | "image/png" | "image/webp";
  /** base64 без префикса data: */
  data: string;
}

/** Последнее сообщение пользователя с картинками - в формате нужного провайдера. */
function withImages<P, T>(messages: ChatMessage[], images: LlmImage[] | undefined, part: (img: LlmImage) => P, text: (t: string) => T) {
  type Out = ChatMessage | { role: ChatMessage["role"]; content: (P | T)[] };
  if (!images?.length) return messages as Out[];
  const i = messages.map((m) => m.role).lastIndexOf("user");
  if (i < 0) return messages as Out[];
  return messages.map((m, j): Out => (j === i ? { role: m.role, content: [...images.map(part), text(m.content)] } : m));
}

export interface DriverResponse {
  text: string;
  input_tokens: number;
  output_tokens: number;
}

const TIMEOUT_MS = 180_000; // локальные модели бывают медленными

/** При формате json/text схема передаётся словами в системном промпте. */
function systemWithSchema(system: string, schema: object, format: LlmFormat): string {
  if (format === "schema") return system;
  return `${system}\n\nОТВЕТ: только один JSON-объект строго по этой JSON-схеме, без текста до и после:\n${JSON.stringify(schema)}`;
}

/** Достаёт JSON из текста: снимает ```json и берёт от первой { до последней }. */
export function extractJson(text: string): string {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  return a >= 0 && b > a ? t.slice(a, b + 1) : t;
}

// ---- Anthropic: родной API, строгая схема через output_config.format ----

async function anthropicCall(c: DriverConn, r: DriverRequest): Promise<DriverResponse> {
  const client = new Anthropic({ apiKey: c.api_key ?? undefined, baseURL: c.base_url || undefined, timeout: TIMEOUT_MS, maxRetries: 1 });
  const res = await client.messages.create({
    model: c.model,
    max_tokens: 4000,
    system: systemWithSchema(r.system, r.schema, r.format),
    messages: withImages(
      r.messages,
      r.images,
      (img) => ({ type: "image" as const, source: { type: "base64" as const, media_type: img.media_type, data: img.data } }),
      (t) => ({ type: "text" as const, text: t })
    ) as Anthropic.MessageParam[],
    ...(r.format === "schema"
      ? { output_config: { format: { type: "json_schema" as const, schema: r.schema as Record<string, unknown> } } }
      : {}),
  });
  if (res.stop_reason === "refusal") throw new Error("Модель отказалась отвечать");
  return {
    text: res.content.map((b) => (b.type === "text" ? b.text : "")).join(""),
    input_tokens: res.usage.input_tokens,
    output_tokens: res.usage.output_tokens,
  };
}

async function anthropicModels(c: DriverConn): Promise<string[]> {
  const client = new Anthropic({ apiKey: c.api_key ?? undefined, baseURL: c.base_url || undefined, timeout: 20_000, maxRetries: 0 });
  const out: string[] = [];
  for await (const m of client.models.list()) out.push(m.id);
  return out;
}

// ---- OpenAI-совместимый: Ollama, LM Studio, OpenAI, OpenRouter, Groq, Gemini, DeepSeek... ----

function headers(c: DriverConn): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json" };
  if (c.api_key) h.authorization = `Bearer ${c.api_key}`;
  return h;
}

async function readError(res: Response): Promise<string> {
  const body = await res.text().catch(() => "");
  try {
    const j = JSON.parse(body);
    return `HTTP ${res.status}: ${j.error?.message ?? j.message ?? body.slice(0, 300)}`;
  } catch {
    return `HTTP ${res.status}: ${body.slice(0, 300)}`;
  }
}

async function openaiCall(c: DriverConn, r: DriverRequest): Promise<DriverResponse> {
  const body: Record<string, unknown> = {
    model: c.model,
    messages: [
      { role: "system", content: systemWithSchema(r.system, r.schema, r.format) },
      ...withImages(
        r.messages,
        r.images,
        (img) => ({ type: "image_url", image_url: { url: `data:${img.media_type};base64,${img.data}` } }),
        (t) => ({ type: "text", text: t })
      ),
    ],
  };
  if (r.format === "schema") body.response_format = { type: "json_schema", json_schema: { name: "reply", schema: r.schema, strict: true } };
  if (r.format === "json") body.response_format = { type: "json_object" };

  const res = await fetch(`${c.base_url}/chat/completions`, {
    method: "POST",
    headers: headers(c),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(await readError(res));
  const j = await res.json();
  const text = j.choices?.[0]?.message?.content;
  if (typeof text !== "string") throw new Error("Пустой ответ модели");
  return { text, input_tokens: j.usage?.prompt_tokens ?? 0, output_tokens: j.usage?.completion_tokens ?? 0 };
}

async function openaiModels(c: DriverConn): Promise<string[]> {
  const res = await fetch(`${c.base_url}/models`, { headers: headers(c), signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(await readError(res));
  const j = await res.json();
  return (Array.isArray(j.data) ? j.data : []).map((m: { id: string }) => m.id).filter(Boolean);
}

// ---- общая точка входа ----

export async function callDriver(c: DriverConn, r: DriverRequest): Promise<DriverResponse> {
  if (c.driver === "anthropic") return anthropicCall(c, r);
  if (c.driver === "openai") return openaiCall(c, r);
  throw new Error("ИИ не подключён");
}

export async function listDriverModels(c: DriverConn): Promise<string[]> {
  const ids = c.driver === "anthropic" ? await anthropicModels(c) : c.driver === "openai" ? await openaiModels(c) : [];
  return [...new Set(ids)].sort();
}
