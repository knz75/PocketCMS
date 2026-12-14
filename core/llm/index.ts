import "server-only";
import { sql } from "../db/pg";
import { env } from "../db/env";
import { validate } from "../validator";
import { loadLlmConfig, type LlmConfig } from "./config";
import { callDriver, extractJson, listDriverModels, type ChatMessage, type DriverConn, type LlmImage } from "./drivers";
import type { LlmFormat } from "./presets";

export type { ChatMessage, LlmImage } from "./drivers";

/**
 * Почему ИИ не ответил:
 *  disabled - ИИ не подключён (выбран "Без ИИ");
 *  quota    - исчерпан месячный лимит, который поставил сам пользователь;
 *  invalid  - модель дважды вернула ответ не по схеме;
 *  error    - сеть, ключ, сервер провайдера.
 * Во всех случаях блок уходит в ручной режим.
 */
export type LlmFailReason = "disabled" | "quota" | "invalid" | "error";

export type StructuredResult<T> =
  | { ok: true; data: T; attempts: number }
  | { ok: false; reason: LlmFailReason; error: string; attempts: number };

export interface StructuredOptions {
  system: string;
  messages: ChatMessage[];
  schema: object;
  /** Картинки к последнему сообщению пользователя (модель должна уметь видеть) */
  images?: LlmImage[];
  /** Для учёта расхода: какой блок и какая операция */
  block?: string;
  operation?: string;
}

async function logUsage(cfg: LlmConfig, o: StructuredOptions, input: number, output: number, ok: boolean) {
  try {
    await sql()`
      insert into llm_usage (block_id, operation, driver, model, input_tokens, output_tokens, ok)
      values (${o.block ?? null}, ${o.operation ?? "structured"}, ${cfg.driver}, ${cfg.model}, ${input}, ${output}, ${ok})`;
  } catch (e) {
    console.warn("[llm] не удалось записать расход", (e as Error).message);
  }
}

export async function usageThisMonth(): Promise<{ requests: number; input_tokens: number; output_tokens: number }> {
  const [r] = await sql()`
    select count(*)::int as requests,
           coalesce(sum(input_tokens), 0)::int as input_tokens,
           coalesce(sum(output_tokens), 0)::int as output_tokens
    from llm_usage where created_at >= date_trunc('month', now())`;
  return r as unknown as { requests: number; input_tokens: number; output_tokens: number };
}

/** Подключён ли ИИ (для UI: показать мастер или сразу ручной режим). */
export async function llmEnabled(): Promise<boolean> {
  return (await loadLlmConfig()).driver !== "none";
}

/**
 * Ответ модели строго по JSON-схеме, через выбранного провайдера.
 * Невалидный JSON или несоответствие схеме - ровно один повтор, потом ошибка
 * (вызывающий блок уходит в ручной режим). Блоки к провайдерам напрямую не обращаются.
 */
export async function structured<T>(opts: StructuredOptions): Promise<StructuredResult<T>> {
  const cfg = await loadLlmConfig();
  if (cfg.driver === "none") return { ok: false, reason: "disabled", error: "ИИ не подключён", attempts: 0 };

  if (cfg.monthly_limit !== null) {
    const used = await usageThisMonth();
    if (used.requests >= cfg.monthly_limit) {
      return { ok: false, reason: "quota", error: `Лимит ${cfg.monthly_limit} запросов в месяц исчерпан`, attempts: 0 };
    }
  }

  let messages = opts.messages;
  let lastError = "";
  let reason: LlmFailReason = "invalid";
  for (let attempt = 1; attempt <= 2; attempt++) {
    let text = "";
    try {
      let input = 0;
      let output = 0;
      if (env("LLM_SIMULATE_INVALID") === "1") text = "{ это не JSON";
      else {
        const r = await callDriver(cfg, { system: opts.system, messages, schema: opts.schema, format: cfg.format, images: opts.images });
        text = r.text;
        input = r.input_tokens;
        output = r.output_tokens;
      }
      const data = JSON.parse(extractJson(text));
      const v = validate(opts.schema, data);
      await logUsage(cfg, opts, input, output, v.ok);
      if (v.ok) return { ok: true, data: data as T, attempts: attempt };
      lastError = "schema: " + v.errors.map((e) => `${e.field} ${e.message}`).join("; ");
      reason = "invalid";
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      reason = e instanceof SyntaxError ? "invalid" : "error";
      if (reason === "invalid") await logUsage(cfg, opts, 0, 0, false);
      if (reason === "error") break; // сеть/ключ: повтор не поможет, SDK уже повторял
    }
    console.warn(`[llm] попытка ${attempt} невалидна: ${lastError}`);
    messages = [
      ...opts.messages,
      ...(text ? [{ role: "assistant" as const, content: text.slice(0, 4000) }] : []),
      { role: "user" as const, content: `Ответ не прошёл проверку (${lastError}). Верни только JSON строго по схеме.` },
    ];
  }
  return { ok: false, reason, error: lastError, attempts: 2 };
}

// ---- Проверка подключения (инсталлятор и админка) ----

const TEST_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["name", "price", "currency"],
  properties: {
    name: { type: "string" },
    price: { type: ["number", "null"] },
    currency: { type: ["string", "null"] },
  },
};
const TEST_SYSTEM = "Извлеки из текста товар: название, цену числом и код валюты ISO. Ответь JSON по схеме.";
const TEST_TEXT = "wiata stalowa 3x5, ocynk, cena 4900 zl brutto";

export interface TestResult {
  status: "ok" | "weak" | "fail";
  /** Лучший формат, который модель выдержала */
  format: LlmFormat | null;
  message: string;
  ms: number;
}

/**
 * Отправляет тестовую задачу и подбирает самый строгий формат, который модель держит:
 * schema -> json -> text. Зелёный (ok) - schema или json; жёлтый (weak) - только текст;
 * красный (fail) - нет связи, ключ неверный или модель не справилась.
 */
export async function testConnection(conn: DriverConn): Promise<TestResult> {
  const t0 = Date.now();
  let lastError = "";
  for (const format of ["schema", "json", "text"] as LlmFormat[]) {
    try {
      const r = await callDriver(conn, {
        system: TEST_SYSTEM,
        messages: [{ role: "user", content: TEST_TEXT }],
        schema: TEST_SCHEMA,
        format,
      });
      const data = JSON.parse(extractJson(r.text));
      if (!validate(TEST_SCHEMA, data).ok) throw new SyntaxError("ответ не по схеме");
      if (Number(data.price) !== 4900) throw new SyntaxError(`неверно извлечена цена: ${data.price}`);
      const ms = Date.now() - t0;
      return format === "text"
        ? { status: "weak", format, message: "Модель отвечает, но плохо держит формат: мастер будет чаще уходить в ручной режим.", ms }
        : { status: "ok", format, message: format === "schema" ? "Работает, строгая схема." : "Работает (формат JSON).", ms };
    } catch (e) {
      lastError = (e as Error).message;
      // Нет связи или ключ неверный - другие форматы не помогут.
      if (!(e instanceof SyntaxError) && !/response_format|json_schema|output_config|format|schema|400/i.test(lastError)) break;
    }
  }
  return { status: "fail", format: null, message: lastError || "Модель не справилась с тестовой задачей", ms: Date.now() - t0 };
}

export async function listModels(conn: DriverConn): Promise<string[]> {
  return listDriverModels(conn);
}
