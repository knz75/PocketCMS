// Готовые варианты подключения ИИ. Чистые данные: используются и формой в браузере, и сервером.
// Технически драйверов два: "anthropic" (родной API) и "openai" (OpenAI-совместимый формат,
// его понимают Ollama, LM Studio, OpenAI, OpenRouter, Groq, DeepSeek и многие другие).

export type LlmDriver = "none" | "anthropic" | "openai";
/** Насколько строго провайдер держит формат: схема / просто JSON / обычный текст. */
export type LlmFormat = "schema" | "json" | "text";
export type LlmKind = "off" | "local" | "cloud";

export interface LlmPreset {
  id: string;
  title: string;
  kind: LlmKind;
  driver: LlmDriver;
  base_url: string;
  needsKey: boolean;
  /** Подсказка рядом с вариантом */
  note: string;
}

export const LLM_PRESETS: LlmPreset[] = [
  {
    id: "none",
    title: "Без ИИ",
    kind: "off",
    driver: "none",
    base_url: "",
    needsKey: false,
    note: "Всё работает вручную: формы, списки. ИИ можно подключить позже в админке.",
  },
  {
    id: "ollama",
    title: "Локально: Ollama",
    kind: "local",
    driver: "openai",
    base_url: "http://localhost:11434/v1",
    needsKey: false,
    note: "Бесплатно, данные не покидают сервер. Нужна установленная Ollama и 8-16 ГБ памяти.",
  },
  {
    id: "lmstudio",
    title: "Локально: LM Studio",
    kind: "local",
    driver: "openai",
    base_url: "http://localhost:1234/v1",
    needsKey: false,
    note: "Бесплатно, данные не покидают сервер. В LM Studio должен быть запущен локальный сервер.",
  },
  {
    id: "anthropic",
    title: "Anthropic Claude",
    kind: "cloud",
    driver: "anthropic",
    base_url: "https://api.anthropic.com",
    needsKey: true,
    note: "Платно по тарифам провайдера. Ключ - в консоли Anthropic.",
  },
  {
    id: "openai",
    title: "OpenAI",
    kind: "cloud",
    driver: "openai",
    base_url: "https://api.openai.com/v1",
    needsKey: true,
    note: "Платно по тарифам провайдера.",
  },
  {
    id: "gemini",
    title: "Google Gemini",
    kind: "cloud",
    driver: "openai",
    base_url: "https://generativelanguage.googleapis.com/v1beta/openai",
    needsKey: true,
    note: "Бывает бесплатный лимит. Условия меняются - проверьте у провайдера, в т.ч. используются ли данные для обучения.",
  },
  {
    id: "openrouter",
    title: "OpenRouter",
    kind: "cloud",
    driver: "openai",
    base_url: "https://openrouter.ai/api/v1",
    needsKey: true,
    note: "Много моделей по одному ключу, часть с бесплатным лимитом. Проверьте условия провайдера.",
  },
  {
    id: "groq",
    title: "Groq",
    kind: "cloud",
    driver: "openai",
    base_url: "https://api.groq.com/openai/v1",
    needsKey: true,
    note: "Бывает бесплатный лимит. Проверьте условия провайдера.",
  },
  {
    id: "deepseek",
    title: "DeepSeek",
    kind: "cloud",
    driver: "openai",
    base_url: "https://api.deepseek.com/v1",
    needsKey: true,
    note: "Платно по тарифам провайдера.",
  },
  {
    id: "custom",
    title: "Другой (OpenAI-совместимый)",
    kind: "cloud",
    driver: "openai",
    base_url: "",
    needsKey: false,
    note: "Любой сервер с OpenAI-совместимым API: адрес, при необходимости ключ.",
  },
];

export const presetById = (id: string) => LLM_PRESETS.find((p) => p.id === id);

/** Публичная часть настроек ИИ (ключ сюда не входит никогда). */
export interface LlmPublicConfig {
  preset: string;
  driver: LlmDriver;
  base_url: string;
  model: string;
  format: LlmFormat;
  /** Своя страховка: не больше N запросов к ИИ в месяц, дальше - ручной режим. null - без лимита */
  monthly_limit: number | null;
  has_key: boolean;
  /** Настройки заданы через .env и в админке не меняются */
  from_env: boolean;
}

export const LLM_OFF: LlmPublicConfig = {
  preset: "none",
  driver: "none",
  base_url: "",
  model: "",
  format: "text",
  monthly_limit: null,
  has_key: false,
  from_env: false,
};
