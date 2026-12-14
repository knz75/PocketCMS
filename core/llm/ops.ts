import "server-only";
import { loadLlmConfig, normalizeInput, resolveKey, saveLlmConfig, toPublic } from "./config";
import { listModels, testConnection, usageThisMonth } from ".";
import { presetById } from "./presets";

/** Понятные сообщения вместо технических ошибок провайдера. */
function humanError(msg: string): string {
  if (/HTTP (400|401|403)/.test(msg) && /key|API_KEY|permission|unauth/i.test(msg)) return "Ключ не подошёл. Скопируйте его ещё раз целиком и вставьте заново.";
  if (/HTTP 429/.test(msg)) return "Google временно ограничил запросы. Подождите минуту и нажмите ещё раз.";
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|timeout|aborted/i.test(msg)) return "Сервер сайта не смог связаться с Google. Проверьте, что у хостинга есть доступ в интернет.";
  return msg;
}

/** Из списка моделей Gemini выбрать быструю основную: свежая "flash" без экспериментальных суффиксов. */
function pickGeminiModels(ids: string[]): string[] {
  const ver = (id: string) => Number(/gemini-(\d+(?:\.\d+)?)/.exec(id)?.[1] ?? 0);
  const list = ids
    .map((id) => id.replace(/^models\//, ""))
    .filter((id) => /^gemini-[\d.]+-flash$/.test(id) || /^gemini-[\d.]+-flash-\d{3}$/.test(id))
    .sort((a, b) => ver(b) - ver(a) || a.length - b.length);
  return [...new Set([...list, "gemini-2.5-flash"])];
}

/**
 * Подключение в одну кнопку: пользователь вставил ключ Google - сервер сам выбирает модель,
 * проверяет и сохраняет. Ничего, кроме ключа, знать не нужно.
 */
async function quickGemini(body: unknown) {
  const key = String((body as Record<string, unknown>)?.api_key ?? "").trim();
  if (key.length < 20) return { status: 400, data: { error: "Вставьте ключ целиком (он длинный, начинается обычно с AIza…)" } };
  const preset = presetById("gemini")!;
  const conn = { driver: preset.driver, base_url: preset.base_url, model: "", api_key: key };
  let ids: string[] = [];
  try {
    ids = await listModels(conn);
  } catch (e) {
    return { status: 200, data: { ok: false, message: humanError((e as Error).message) } };
  }
  let last = "";
  for (const model of pickGeminiModels(ids).slice(0, 3)) {
    const t = await testConnection({ ...conn, model });
    if (t.status !== "fail") {
      await saveLlmConfig({ preset: "gemini", driver: preset.driver, base_url: preset.base_url, model, api_key: key, format: t.format!, monthly_limit: null });
      return { status: 200, data: { ok: true, model, message: "Gemini подключён" } };
    }
    last = t.message;
    if (/HTTP (400|401|403|429)/.test(last) && !/model/i.test(last)) break;
  }
  return { status: 200, data: { ok: false, message: humanError(last) } };
}

/**
 * Операции формы "Подключение ИИ". Одна логика для инсталлятора и админки;
 * кто имеет право их вызывать, решает маршрут.
 */
export async function llmOp(op: string, body: unknown): Promise<{ status: number; data: unknown }> {
  if (op === "get") {
    const cfg = await loadLlmConfig();
    const usage = await usageThisMonth().catch(() => null);
    return { status: 200, data: { config: toPublic(cfg), usage } };
  }

  if (op === "quick") {
    if ((await loadLlmConfig()).from_env) return { status: 409, data: { error: "ИИ настроен через переменные окружения" } };
    return quickGemini(body);
  }

  const n = normalizeInput(body, op !== "models");
  if (!n.ok) return { status: 400, data: { error: n.error } };
  const cfg = n.cfg;

  const current = await loadLlmConfig();
  if (current.from_env && op === "save") return { status: 409, data: { error: "ИИ настроен через .env - меняйте там" } };

  if (op === "save") {
    await saveLlmConfig(cfg);
    return { status: 200, data: { ok: true } };
  }

  if (cfg.driver === "none") return { status: 400, data: { error: "Выберите провайдера" } };
  const conn = { driver: cfg.driver, base_url: cfg.base_url!, model: cfg.model ?? "", api_key: await resolveKey(cfg) };

  if (op === "models") {
    try {
      return { status: 200, data: { models: await listModels(conn) } };
    } catch (e) {
      return { status: 200, data: { models: [], error: (e as Error).message } };
    }
  }

  if (op === "test") {
    if (!conn.model) return { status: 400, data: { error: "Укажите модель" } };
    return { status: 200, data: await testConnection(conn) };
  }

  return { status: 404, data: { error: "unknown op" } };
}
