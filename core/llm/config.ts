import "server-only";
import { getSettings, setSetting } from "../db/settings";
import { env } from "../db/env";
import { deleteSecret, getSecret, setSecret } from "../secrets";
import { LLM_OFF, presetById, type LlmDriver, type LlmFormat, type LlmPublicConfig } from "./presets";

const KEY_NAME = "llm_api_key";

/** Полная конфигурация для вызова (с ключом). Только сервер. */
export interface LlmConfig extends LlmPublicConfig {
  api_key: string | null;
}

/**
 * Откуда ИИ: из .env (если задан LLM_DRIVER - для администраторов серверов)
 * или из настроек, выбранных при установке / в админке. Ключ - в secrets, зашифрован.
 */
export async function loadLlmConfig(): Promise<LlmConfig> {
  const envDriver = env("LLM_DRIVER") as LlmDriver | undefined;
  if (envDriver) {
    const key = env("LLM_API_KEY") ?? (envDriver === "anthropic" ? env("ANTHROPIC_API_KEY") : undefined) ?? null;
    return {
      preset: "env",
      driver: envDriver,
      base_url: env("LLM_BASE_URL") ?? presetFor(envDriver),
      model: env("LLM_MODEL") ?? "",
      format: (env("LLM_FORMAT") as LlmFormat) ?? "schema",
      monthly_limit: env("LLM_MONTHLY_LIMIT") ? Number(env("LLM_MONTHLY_LIMIT")) : null,
      has_key: !!key,
      from_env: true,
      api_key: key,
    };
  }

  let saved: Partial<LlmPublicConfig> | undefined;
  try {
    saved = (await getSettings()).llm as Partial<LlmPublicConfig> | undefined;
  } catch {
    saved = undefined; // таблиц ещё нет (идёт установка)
  }
  if (!saved || !saved.driver || saved.driver === "none") return { ...LLM_OFF, api_key: null };
  const key = await getSecret(null, KEY_NAME).catch(() => null);
  return {
    ...LLM_OFF,
    ...saved,
    has_key: !!key,
    from_env: false,
    api_key: key,
  } as LlmConfig;
}

function presetFor(driver: LlmDriver): string {
  return driver === "anthropic" ? "https://api.anthropic.com" : "";
}

export function toPublic(c: LlmConfig): LlmPublicConfig {
  const { api_key: _omit, ...pub } = c;
  void _omit;
  return pub;
}

export interface LlmInput {
  preset: string;
  base_url?: string;
  model?: string;
  api_key?: string;
  format?: LlmFormat;
  monthly_limit?: number | null;
}

/** Проверка и нормализация ввода формы. Ключ: пустой = оставить сохранённый. */
export function normalizeInput(raw: unknown, requireModel = true): { ok: true; cfg: LlmInput & { driver: LlmDriver } } | { ok: false; error: string } {
  const b = (raw ?? {}) as Record<string, unknown>;
  const preset = presetById(String(b.preset ?? ""));
  if (!preset) return { ok: false, error: "Выберите вариант подключения" };
  if (preset.driver === "none") return { ok: true, cfg: { preset: "none", driver: "none" } };

  const base_url = String(b.base_url ?? preset.base_url).trim().replace(/\/+$/, "");
  try {
    const u = new URL(base_url);
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error();
  } catch {
    return { ok: false, error: "Некорректный адрес сервера ИИ" };
  }
  const model = String(b.model ?? "").trim();
  if ((requireModel && !model) || model.length > 200) return { ok: false, error: "Укажите модель" };
  const limit = b.monthly_limit === null || b.monthly_limit === "" || b.monthly_limit === undefined ? null : Number(b.monthly_limit);
  if (limit !== null && (!Number.isInteger(limit) || limit < 0)) return { ok: false, error: "Лимит - целое число запросов в месяц" };
  const format = ["schema", "json", "text"].includes(String(b.format)) ? (b.format as LlmFormat) : undefined;
  const api_key = typeof b.api_key === "string" && b.api_key.trim() ? b.api_key.trim() : undefined;

  return { ok: true, cfg: { preset: preset.id, driver: preset.driver, base_url, model, api_key, format, monthly_limit: limit } };
}

/** Сохранить выбор. Ключ шифруется в secrets; в settings ключа нет. */
export async function saveLlmConfig(cfg: LlmInput & { driver: LlmDriver }) {
  if (cfg.driver === "none") {
    await setSetting("llm", { ...LLM_OFF, has_key: undefined, from_env: undefined });
    await deleteSecret(null, KEY_NAME);
    return;
  }
  const prev = (await getSettings()).llm as Partial<LlmPublicConfig> | undefined;
  if (cfg.api_key) await setSecret(null, KEY_NAME, cfg.api_key);
  // Сменили провайдера без нового ключа - старый ключ не должен уйти чужому серверу.
  else if (prev?.preset !== cfg.preset) await deleteSecret(null, KEY_NAME);
  await setSetting("llm", {
    preset: cfg.preset,
    driver: cfg.driver,
    base_url: cfg.base_url,
    model: cfg.model,
    format: cfg.format ?? "schema",
    monthly_limit: cfg.monthly_limit ?? null,
  });
}

/** Ключ для проверки: введённый сейчас или уже сохранённый. */
export async function resolveKey(input: LlmInput): Promise<string | null> {
  if (input.api_key) return input.api_key;
  return getSecret(null, KEY_NAME).catch(() => null);
}
