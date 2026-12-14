"use client";
import { __, adminLang } from "@/core/i18n/admin";
import { useEffect, useState } from "react";
import { LLM_PRESETS, presetById, type LlmFormat, type LlmPublicConfig } from "@/core/llm/presets";

type Api = (op: string, body?: unknown) => Promise<Record<string, unknown>>;

interface TestResult {
  status: "ok" | "weak" | "fail";
  format: LlmFormat | null;
  message: string;
  ms: number;
}

const GROUPS: { kind: string; title: string }[] = [
  { kind: "off", title: "Без ИИ" },
  { kind: "local", title: "Локальный ИИ (бесплатно, данные остаются у вас)" },
  { kind: "cloud", title: "Облачный провайдер (свой ключ: бесплатный лимит или платно)" },
];

/**
 * Форма "Подключение ИИ" - как реквизиты базы данных при установке.
 * Используется в инсталляторе и в админке; api() ведёт на соответствующий маршрут.
 */
/**
 * Главный путь для обычного человека: Gemini от Google, бесплатно, нужен только ключ.
 * Инструкция по шагам, одно поле, одна кнопка; модель и формат сервер подбирает сам.
 */
function GeminiQuick({ api, onDone }: { api: Api; onDone: () => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; message: string; model?: string } | null>(null);
  async function connect() {
    setBusy(true);
    setRes(null);
    try {
      const r = (await api("quick", { api_key: key })) as { ok: boolean; message: string; model?: string };
      setRes(r);
      if (r.ok) setTimeout(onDone, 900);
    } catch (e) {
      setRes({ ok: false, message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="gemini">
      <h3>{__("Подключить Gemini от Google - бесплатно")}</h3>
      <ol className="howto">
        <li>
          {__("Откройте")}{" "}
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
            Google AI Studio
          </a>{" "}
          {__("(откроется в новой вкладке).")}
        </li>
        <li>{__("Войдите своим Google-аккаунтом (тем же, что для Gmail или YouTube).")}</li>
        <li>
          {__("Нажмите кнопку")}{" "}<b>Create API key</b>{adminLang() === "ru" ? " («Создать ключ»)." : "."}
        </li>
        <li>{__("Скопируйте появившийся ключ, вернитесь сюда и вставьте его в поле ниже.")}</li>
      </ol>
      <div className="row-inline">
        <input
          className="grow"
          type="password"
          value={key}
          autoComplete="off"
          placeholder={__("Вставьте ключ сюда")}
          onChange={(e) => (setKey(e.target.value), setRes(null))}
        />
        <button type="button" className="btn primary" disabled={busy || key.trim().length < 20} onClick={connect}>
          {busy ? __("Подключаю…") : __("Подключить")}
        </button>
      </div>
      {res && <div className={`ai-test ${res.ok ? "ok" : "fail"}`}>{res.ok ? `✓ ${__(res.message)}` : `✗ ${__(res.message)}`}</div>}
      <p className="muted small">
        {__("Бесплатного лимита Google обычно хватает для небольшого сайта, но условия Google иногда меняет. На бесплатном тарифе Google может использовать тексты запросов для улучшения своих моделей - не отправляйте помощнику секретное.")}
      </p>
    </div>
  );
}

export default function AiForm({
  api,
  onSaved,
  saveLabel = __("Сохранить"),
  allowSkip = false,
}: {
  api: Api;
  onSaved: () => void;
  saveLabel?: string;
  allowSkip?: boolean;
}) {
  const [initial, setInitial] = useState<LlmPublicConfig | null>(null);
  const [usage, setUsage] = useState<{ requests: number; input_tokens: number; output_tokens: number } | null>(null);
  const [preset, setPreset] = useState("none");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [limit, setLimit] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [modelsNote, setModelsNote] = useState<string | null>(null);
  const [test, setTest] = useState<TestResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    return api("get").then((r) => {
      const c = r.config as LlmPublicConfig;
      setInitial(c);
      setUsage((r.usage as typeof usage) ?? null);
      if (c.driver !== "none") {
        setPreset(c.preset);
        setBaseUrl(c.base_url);
        setModel(c.model);
        setLimit(c.monthly_limit === null ? "" : String(c.monthly_limit));
      }
    });
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const p = presetById(preset);
  const keySaved = !!initial?.has_key && initial.preset === preset;
  const body = () => ({ preset, base_url: baseUrl, api_key: apiKey, model, monthly_limit: limit, format: test?.format ?? undefined });

  function choose(id: string) {
    const np = presetById(id)!;
    setPreset(id);
    setBaseUrl(initial?.preset === id ? initial.base_url : np.base_url);
    setModel(initial?.preset === id ? initial.model : "");
    setApiKey("");
    setModels([]);
    setModelsNote(null);
    setTest(null);
    setError(null);
  }

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(name);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const loadModels = () =>
    run("models", async () => {
      const r = await api("models", body());
      const list = (r.models as string[]) ?? [];
      setModels(list);
      setModelsNote(r.error ? __("Список не получен: {0}", { 0: r.error }) : list.length ? __("Моделей: {0}", { 0: list.length }) : __("Сервер не вернул ни одной модели"));
      if (!model && list.length) setModel(list[0]);
    });

  const runTest = () =>
    run("test", async () => {
      setTest(null);
      setTest((await api("test", body())) as unknown as TestResult);
    });

  const save = () =>
    run("save", async () => {
      await api("save", body());
      onSaved();
    });

  if (!initial) return <p className="muted">{__("Загрузка…")}</p>;
  if (initial.from_env)
    return (
      <div>
        <p>
          {__("ИИ настроен через переменные окружения (")}<code>LLM_DRIVER</code>): {initial.driver}{__(", модель")}{" "}{initial.model || "—"}{__(". Меняется только в .env.")}
        </p>
        <button className="btn primary" onClick={onSaved}>
          {saveLabel}
        </button>
      </div>
    );

  const canSave = preset === "none" || test?.status === "ok" || test?.status === "weak";
  const current = initial.driver === "none" ? null : `${presetById(initial.preset)?.title ?? initial.driver}${initial.model ? " · " + initial.model : ""}`;
  // Облачному ИИ нужен ключ. Без него (копия перенесена без пароля) - честно сказать, а не «подключено».
  const keyLost = !!current && presetById(initial.preset)?.kind === "cloud" && !initial.has_key && !initial.from_env;
  const skip = () =>
    run("save", async () => {
      await api("save", { preset: "none" });
      onSaved();
    });

  return (
    <div className="ai-form">
      {current &&
        (keyLost ? (
          <div className="ai-test fail">{__("Выбран {0}, но ключа нет - он не переносится в копии без пароля. Вставьте ключ снова.", { 0: current })}</div>
        ) : (
          <div className="ai-test ok">{__("Сейчас подключено:")}{" "}{current}</div>
        ))}
      <GeminiQuick api={api} onDone={() => load().then(onSaved)} />
      {allowSkip && (
        <p>
          <button type="button" className="link" disabled={!!busy} onClick={skip}>
            {__("Пропустить - подключу потом (всё будет работать вручную)")}
          </button>
        </p>
      )}

      <details className="ai-advanced" open={!!current && initial.preset !== "gemini"}>
        <summary>{__("Другие варианты - для опытных: OpenAI, Claude, свой сервер ИИ…")}</summary>
      {GROUPS.map((g) => (
        <fieldset key={g.kind} className="ai-group">
          <legend>{__(g.title)}</legend>
          {LLM_PRESETS.filter((x) => x.kind === g.kind).map((x) => (
            <label key={x.id} className={`ai-opt ${preset === x.id ? "sel" : ""}`}>
              <input type="radio" name="ai-preset" checked={preset === x.id} onChange={() => choose(x.id)} />
              <span>
                <strong>{__(x.title)}</strong>
                <small className="muted">{__(x.note)}</small>
              </span>
            </label>
          ))}
        </fieldset>
      ))}

      {p && p.driver !== "none" && (
        <div className="ai-conn">
          <label className="field">
            <span>{__("Адрес сервера ИИ")}</span>
            <input value={baseUrl} onChange={(e) => (setBaseUrl(e.target.value), setTest(null))} placeholder="https://…/v1" />
          </label>
          <label className="field">
            <span>{__("API-ключ")}{" "}{p.needsKey ? "*" : __("(если сервер требует)")}</span>
            <input
              type="password"
              value={apiKey}
              autoComplete="off"
              onChange={(e) => (setApiKey(e.target.value), setTest(null))}
              placeholder={keySaved ? __("сохранён - оставьте пустым, чтобы не менять") : ""}
            />
          </label>
          <label className="field">
            <span>{__("Модель *")}</span>
            <div className="row-inline">
              <input list="ai-models" value={model} onChange={(e) => (setModel(e.target.value), setTest(null))} placeholder={__("например, llama3.1:8b")} />
              <button type="button" className="btn sm" disabled={!!busy} onClick={loadModels}>
                {busy === "models" ? "…" : __("Список моделей")}
              </button>
            </div>
            <datalist id="ai-models">
              {models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            {modelsNote && <small className="muted">{modelsNote}</small>}
          </label>
          <label className="field">
            <span>{__("Лимит запросов в месяц (пусто - без лимита)")}</span>
            <input value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder={__("например, 500")} />
          </label>

          <button type="button" className="btn" disabled={!!busy || !model || (p.needsKey && !apiKey && !keySaved)} onClick={runTest}>
            {busy === "test" ? __("Проверяю… (локальная модель может думать до минуты)") : __("Проверить подключение")}
          </button>
          {test && (
            <div className={`ai-test ${test.status}`}>
              {test.status === "ok" ? "✓" : test.status === "weak" ? "!" : "✗"} {__(test.message)}{" "}
              <span className="muted">({Math.round(test.ms / 100) / 10}{" "}{__("с)")}</span>
            </div>
          )}
        </div>
      )}

      {usage && initial.driver !== "none" && (
        <p className="muted small">
          {__("В этом месяце запросов: {0}, токенов: {1} на входе и {2} на выходе.", { 0: usage.requests.toLocaleString(adminLang()), 1: usage.input_tokens.toLocaleString(adminLang()), 2: usage.output_tokens.toLocaleString(adminLang()) })}
        </p>
      )}
      <div className="btns">
        <button className="btn" disabled={!!busy || !canSave} onClick={save} title={canSave ? "" : __("Сначала успешно проверьте подключение")}>
          {saveLabel}
        </button>
      </div>
      </details>
      {error && <div className="err">{error}</div>}
    </div>
  );
}
