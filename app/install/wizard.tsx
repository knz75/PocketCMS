"use client";
import { __, adminLang } from "@/core/i18n/admin";
import { LangSwitch } from "@/core/i18n/provider";
import { useEffect, useState } from "react";
import AiForm from "../_components/ai-form";
import UploadProgress from "@/core/ui/upload-progress";
import { sendForm } from "@/core/ui/upload";
import { languageLabel, BUILTIN, LANGUAGE_CODES, languageName } from "@/core/site/i18n";
import { allCurrencies, currencyName } from "@/core/site/money";

const REGION_CUR: Record<string, string> = { PL: "PLN", UA: "UAH", US: "USD", GB: "GBP", CZ: "CZK", CH: "CHF", SE: "SEK", NO: "NOK", DK: "DKK", TR: "TRY", JP: "JPY", CN: "CNY", IN: "INR", BR: "BRL", CA: "CAD", AU: "AUD", KZ: "KZT", GE: "GEL", RU: "RUB", BY: "BYN", HU: "HUF", RO: "RON", BG: "BGN", IL: "ILS", AE: "AED", SA: "SAR", MX: "MXN", KR: "KRW" };
const EURO = ["DE", "FR", "ES", "IT", "NL", "BE", "AT", "PT", "IE", "FI", "GR", "SK", "SI", "LT", "LV", "EE", "LU", "MT", "CY", "HR"];
const LANG_CUR: Record<string, string> = { pl: "PLN", uk: "UAH", de: "EUR", fr: "EUR", es: "EUR", it: "EUR", nl: "EUR", pt: "EUR", tr: "TRY", ja: "JPY", zh: "CNY", cs: "CZK", en: "USD" };
function guessCurrency(tag: string): string {
  const region = tag.split("-")[1]?.toUpperCase();
  if (region && EURO.includes(region)) return "EUR";
  if (region && REGION_CUR[region]) return REGION_CUR[region];
  return LANG_CUR[tag.split("-")[0]] ?? "USD";
}

const STEPS = ["База данных", "Администратор", "Ваш сайт", "Какой сайт", "Оформление", "ИИ-помощник", "Готово"];

async function api(path: string, body?: unknown) {
  const res = await fetch(`/api/install/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !("progress" in data)) throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), { data });
  return data;
}

export default function Wizard({ needCode }: { needCode: boolean }) {
  const [locked, setLocked] = useState(needCode);
  if (locked)
    return (
      <main className="install">
        <LangSwitch />
        <h1>{__("Установка CMS")}</h1>
        <section className="panel">
          <CodeStep onOk={() => setLocked(false)} />
        </section>
      </main>
    );
  return <Steps />;
}

/** Код установки из лога сервера: без него чужой человек не займёт свежий сайт. */
function CodeStep({ onOk }: { onOk: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        api("code", { code })
          .then(onOk)
          .catch((err) => setError((err as Error).message))
          .finally(() => setBusy(false));
      }}
    >
      <h2>{__("Код установки")}</h2>
      <p className="muted">{__("Он в логе сервера: строка «Код установки». На хостинге - вкладка логов, в Docker - docker compose logs.")}</p>
      <label className="field">
        <span>{__("Код")}</span>
        <input value={code} onChange={(e) => setCode(e.target.value)} required autoFocus autoComplete="off" spellCheck={false} placeholder="XXXXX-XXXXX" />
      </label>
      <button className="btn primary" disabled={busy}>
        {__("Продолжить")}
      </button>
      {error && <div className="err">{error}</div>}
    </form>
  );
}

function Steps() {
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // Перезагрузили страницу посреди установки - продолжаем с первого незавершённого шага.
  useEffect(() => {
    api("state").then((r) => setStep(r.resume ?? 0)).catch(() => {});
  }, []);
  // Следующий шаг решает сервер: пропускает «Оформление», если блока темы нет.
  const next = () =>
    api("state")
      .then((r) => setStep(r.resume ?? 0))
      .catch(() => setStep((s) => s + 1));

  return (
    <main className="install">
      <LangSwitch />
      <h1>{__("Установка CMS")}</h1>
      <ol className="steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? "cur" : i < step ? "done" : ""}>
            {i + 1}. {__(s)}
          </li>
        ))}
      </ol>
      <section className="panel">
        {step === 0 && <EnvCheck />}
        {step === 0 && <DbStep busy={busy} run={run} onNext={next} />}
        {step === 1 && <AdminStep busy={busy} run={run} onNext={next} />}
        {step === 2 && <SettingsStep busy={busy} run={run} onNext={next} />}
        {step === 3 && <BlocksStep busy={busy} run={run} onNext={next} />}
        {step === 4 && <ThemeStep busy={busy} run={run} onNext={next} />}
        {step === 5 && <AiStep onNext={next} />}
        {step === 6 && <FinishStep busy={busy} run={run} />}
        {error && <div className="err">{error}</div>}
      </section>
    </main>
  );
}

type StepProps = { busy: boolean; run: (fn: () => Promise<void>) => void; onNext: () => void };

function DbStep({ busy, run, onNext }: StepProps) {
  const [state, setState] = useState<{ configured: boolean; from_env: boolean } | null>(null);
  const [mode, setMode] = useState<"choose" | "own">("choose");
  const [done, setDone] = useState(false);
  useEffect(() => {
    api("db").then(setState).catch(() => setState({ configured: false, from_env: false }));
  }, []);

  const finish = () => {
    setDone(true);
    setTimeout(onNext, 700);
  };
  const tryHere = () =>
    run(async () => {
      await api("db", { mode: "embedded" });
      finish();
    });

  if (!state) return <p className="muted">{__("Загрузка…")}</p>;
  if (done) return <div className="ai-test ok">{__("✓ База готова, таблицы созданы. Переходим дальше…")}</div>;
  if (state.from_env)
    return (
      <>
        <h2>{__("База данных")}</h2>
        <p>{__("База уже указана в настройках сервера. Осталось создать в ней таблицы.")}</p>
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api("db", {});
              finish();
            })
          }
        >
          {busy ? __("Создаю…") : __("Создать таблицы и дальше")}
        </button>
      </>
    );

  if (mode === "own") return <OwnDbForm busy={busy} run={run} onDone={finish} onBack={() => setMode("choose")} />;

  return (
    <>
      <h2>{__("Где будут храниться данные сайта?")}</h2>
      <p className="muted">{__("Страницы, пользователи и настройки сайта хранятся в базе данных. Выберите вариант:")}</p>
      <div className="choices">
        <button className="choice main" disabled={busy} onClick={tryHere}>
          <b>{busy ? __("Создаю базу…") : __("Встроенная база")}</b>
          <span>{__("Ничего устанавливать не нужно - база создастся сама за пару секунд в папке данных. Подходит для своего компьютера и для сервера, где диск не стирается (VPS, Docker с томом).")}</span>
        </button>
        <button className="choice" disabled={busy} onClick={() => setMode("own")}>
          <b>{__("Подключить свою базу PostgreSQL")}</b>
          <span>{__("Для хостингов, которые стирают диск (Render и др.), или если PostgreSQL у вас уже есть. Бесплатно - neon.tech, supabase.com.")}</span>
        </button>
      </div>
    </>
  );
}

function OwnDbForm({ busy, run, onDone, onBack }: { busy: boolean; run: StepProps["run"]; onDone: () => void; onBack: () => void }) {
  const [v, setV] = useState({ host: "localhost", port: "5432", database: "cms", user: "postgres", password: "", url: "" });
  const [ssl, setSsl] = useState<boolean | null>(null); // null = автоматически
  const [byUrl, setByUrl] = useState(false);
  const [canCreate, setCanCreate] = useState(false);
  const local = v.host === "localhost" || v.host === "127.0.0.1";
  const sslOn = ssl ?? !local;
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => (setV({ ...v, [k]: e.target.value }), setCanCreate(false));

  const connect = (create = false) =>
    run(async () => {
      try {
        await api("db", byUrl ? { url: v.url, create } : { ...v, ssl: sslOn, create });
        onDone();
      } catch (e) {
        setCanCreate(!!(e as { data?: { can_create?: boolean } }).data?.can_create);
        throw e;
      }
    });

  return (
    <form onSubmit={(e) => (e.preventDefault(), connect())}>
      <p>
        <button type="button" className="link" onClick={onBack}>
          {__("← назад к выбору")}
        </button>
      </p>
      <h2>{__("Своя база PostgreSQL")}</h2>
      <div className="hint">
        <b>{__("На хостинге:")}</b>{" "}{__("создайте в панели базу PostgreSQL - хостинг покажет сервер, имя базы, пользователя и пароль.")}
        <br />
        <b>{__("На своём компьютере:")}</b>{" "}{__("оставьте сервер localhost и пользователя postgres, впишите пароль, который задали при установке PostgreSQL. Если базы ещё нет, CMS предложит создать её сама.")}
      </div>
      {byUrl ? (
        <label className="field">
          <span>{__("Строка подключения")}</span>
          <input value={v.url} onChange={set("url")} placeholder="postgresql://user:password@host:5432/dbname" required />
        </label>
      ) : (
        <>
          <div className="row-inline">
            <label className="field grow">
              <span>{__("Сервер базы")}</span>
              <input value={v.host} onChange={set("host")} required />
            </label>
            <label className="field db-port">
              <span>{__("Порт")}</span>
              <input value={v.port} onChange={set("port")} inputMode="numeric" />
            </label>
          </div>
          <label className="field">
            <span>{__("Имя базы")}</span>
            <input value={v.database} onChange={set("database")} required />
          </label>
          <label className="field">
            <span>{__("Пользователь")}</span>
            <input value={v.user} onChange={set("user")} required autoComplete="off" />
          </label>
          <label className="field">
            <span>{__("Пароль")}</span>
            <input type="password" value={v.password} onChange={set("password")} autoComplete="new-password" />
          </label>
          <label className="check">
            <input type="checkbox" checked={sslOn} onChange={(e) => setSsl(e.target.checked)} />{" "}{__("Защищённое соединение (SSL) - обычно нужно, если база не на этом же компьютере")}
          </label>
        </>
      )}
      <p>
        <button type="button" className="link" onClick={() => setByUrl(!byUrl)}>
          {byUrl ? __("Ввести по полям") : __("Хостинг дал одну строку подключения? Вставить её")}
        </button>
      </p>
      <div className="btns">
        {canCreate ? (
          <button type="button" className="btn primary" disabled={busy} onClick={() => connect(true)}>
            {busy ? __("Создаю…") : __("Создать базу «{0}» и дальше", { 0: byUrl ? "из строки" : v.database })}
          </button>
        ) : (
          <button className="btn primary" disabled={busy}>
            {busy ? __("Подключаюсь…") : __("Подключить и дальше")}
          </button>
        )}
      </div>
    </form>
  );
}

/** Проверка сервера: показывается, только если что-то не так. */
function EnvCheck() {
  const [items, setItems] = useState<{ level: string; text: string; hint?: string; vars?: Record<string, string | number> }[]>([]);
  useEffect(() => {
    api("env").then((r) => setItems(r.items ?? [])).catch(() => {});
  }, []);
  const bad = items.filter((i) => i.level !== "ok");
  if (!bad.length) return null;
  return (
    <div className="env-check">
      <b>{__("Проверка сервера")}</b>
      {bad.map((i) => (
        <div key={i.text} className={i.level === "error" ? "err" : "warn"}>
          {__(i.text, i.vars)}
          {i.hint && <div className="muted">{__(i.hint, i.vars)}</div>}
        </div>
      ))}
    </div>
  );
}

/** Перенос готового сайта с компьютера: копия вместо создания нового. */
function RestoreBox({ busy, run, open, setOpen }: Pick<StepProps, "busy" | "run"> & { open: boolean; setOpen: (v: boolean) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [done, setDone] = useState<number | null>(null);
  if (!open)
    return (
      <p className="muted restore-link">
        {__("Сайт уже сделан на компьютере?")}{" "}
        <button type="button" className="linkish" onClick={() => setOpen(true)}>
          {__("Перенести его из копии")}
        </button>
      </p>
    );
  return (
    <div className="restore-box">
      <h2>{__("Перенос сайта из копии")}</h2>
      <p className="muted">{__("На компьютере откройте в админке «Копии и сервер» и скачайте копию. Здесь выберите этот файл: сайт, записи, картинки и вход администратора перенесутся как есть.")}</p>
      <label className="field">
        <span>{__("Файл копии (.cmsbackup)")}</span>
        <input type="file" accept=".cmsbackup" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      {done !== null && file && <UploadProgress file={file} done={done} after={__("Переношу сайт… Это может занять минуту, не закрывайте страницу.")} />}
      <label className="field">
        <span>{__("Пароль копии - если скачивали с ключами")}</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
      </label>
      <div className="row-inline">
        <button
          type="button"
          className="btn primary"
          disabled={busy || !file}
          onClick={() =>
            run(async () => {
              const fd = new FormData();
              fd.append("file", file!);
              fd.append("password", password);
              setDone(0);
              try {
                const r = await sendForm<{ error?: string; redirect?: string }>("/api/install/restore", fd, setDone, __("Нет связи с сервером"));
                if (!r.ok) throw new Error(r.data.error ?? `HTTP ${r.status}`);
                location.href = r.data.redirect ?? "/login";
              } finally {
                setDone(null);
              }
            })
          }
        >
          {busy ? __("Переношу…") : __("Перенести сайт")}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          {__("Отмена - создать новый сайт")}
        </button>
      </div>
    </div>
  );
}

function AdminStep({ busy, run, onNext }: StepProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [restore, setRestore] = useState(false);
  return (
    <>
    <RestoreBox busy={busy} run={run} open={restore} setOpen={setRestore} />
    {!restore && (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api("admin", { email, password });
          onNext();
        });
      }}
    >
      <h2>{__("Ваш вход в админку")}</h2>
      <p className="muted">{__("Запомните email и пароль - с ними вы будете входить в управление сайтом.")}</p>
      <label className="field">
        <span>Email</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
      </label>
      <label className="field">
        <span>{__("Пароль (от 8 символов)")}</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required autoComplete="new-password" />
      </label>
      <button className="btn primary" disabled={busy}>
        {__("Создать и дальше")}
      </button>
    </form>
    )}
    </>
  );
}

function SettingsStep({ busy, run, onNext }: StepProps) {
  const [v, setV] = useState({ project_name: "", language: adminLang() as string, currency: "USD" });
  // Язык сайта - язык браузера, если он есть в списке (иначе язык установщика); валюта по стране
  // браузера (ru-PL -> PLN), иначе по языку. Владелец видит и меняет.
  useEffect(() => {
    const base = navigator.language.split("-")[0].toLowerCase();
    setV((x) => ({ ...x, language: LANGUAGE_CODES.includes(base) ? base : x.language, currency: guessCurrency(navigator.language) }));
  }, []);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api("settings", v);
          onNext();
        });
      }}
    >
      <h2>{__("Ваш сайт")}</h2>
      <label className="field">
        <span>{__("Название сайта - будет в шапке и во вкладке браузера")}</span>
        <input value={v.project_name} onChange={(e) => setV({ ...v, project_name: e.target.value })} placeholder={__("Например: Мастерская Ивана")} required />
      </label>
      <label className="field">
        <span>{__("Язык")}</span>
        <select value={v.language} onChange={(e) => setV({ ...v, language: e.target.value })}>
          {LANGUAGE_CODES.map((c) => ({ c, n: languageName(c, adminLang()) }))
            .sort((a, b) => (BUILTIN[a.c] ? 0 : 1) - (BUILTIN[b.c] ? 0 : 1) || a.n.localeCompare(b.n, adminLang()))
            .map(({ c, n }) => (
              <option key={c} value={c}>
                {languageLabel(c, adminLang())}
              </option>
            ))}
        </select>
        <small className="muted">{__("Язык, который увидят посетители: кнопки, формы, даты. Потом меняется в «Настройках сайта».")}</small>
      </label>
      <label className="field">
        <span>{__("Валюта")}</span>
        <select value={v.currency} onChange={(e) => setV({ ...v, currency: e.target.value })}>
          {allCurrencies().map((c) => (
            <option key={c} value={c}>
              {c} - {currencyName(c, adminLang())}
            </option>
          ))}
        </select>
        <small className="muted">{__("Для цен и оплаты, если они понадобятся.")}</small>
      </label>
      <button className="btn primary" disabled={busy}>
        {__("Дальше")}
      </button>
    </form>
  );
}

function AiStep({ onNext }: { onNext: () => void }) {
  return (
    <>
      <h2>{__("ИИ-помощник")}</h2>
      <p className="muted">
        {__("С ИИ сайт меняется словами: «сделай цвет бирюзовым», «вот скриншот - сделай похоже», «нужен раздел для моей коллекции: название, фото, год». Он делает разделы под ваше дело, собирает главную и заполняет записи из текста. Без него всё работает вручную, подключить можно потом: «Настройки → ИИ».")}
      </p>
      <AiForm api={(op, body) => api("ai-" + op, body ?? {})} onSaved={onNext} saveLabel={__("Сохранить и дальше")} allowSkip />
    </>
  );
}

interface BlockInfo {
  id: string;
  title: string;
  description: string;
  stub: boolean;
  requires: string[];
}

/** Готовые наборы блоков. Выбор только ставит галочки - потом всё меняется в админке. */
const PRESETS: { id: string; title: string; text: string; blocks: string[] }[] = [
  { id: "card", title: "Сайт из страниц", text: "О чём угодно: о вас, деле, клубе, хобби. Страницы собираются из готовых секций, свои разделы потом можно сделать с ИИ.", blocks: ["theme", "pages"] },
  { id: "shop", title: "Сайт с каталогом товаров", text: "Страницы плюс каталог: товары с фото и ценами, ИИ-помощник для карточек.", blocks: ["theme", "pages", "products", "showcase"] },
  { id: "custom", title: "Соберу сам", text: "Отметить нужные блоки вручную.", blocks: [] },
];

function BlocksStep({ busy, run, onNext }: StepProps) {
  const [list, setList] = useState<BlockInfo[]>([]);
  const [preset, setPreset] = useState<string | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  useEffect(() => {
    api("blocks").then(setList);
  }, []);
  const has = (id: string) => list.some((b) => b.id === id && !b.stub);
  const choose = (pid: string) => {
    const pr = PRESETS.find((x) => x.id === pid)!;
    setPreset(pid);
    setSel(pid === "custom" ? (sel.length ? sel : ["theme", "pages"].filter(has)) : pr.blocks.filter(has));
  };
  const install = () =>
    run(async () => {
      await api("blocks", { selected: sel });
      onNext();
    });

  return (
    <>
      <h2>{__("Какой сайт делаем?")}</h2>
      <p className="muted">{__("Сайт собирается из блоков. Выберите готовый набор - потом в админке можно добавить или убрать любой блок.")}</p>
      <div className="choices">
        {PRESETS.filter((pr) => pr.id === "custom" || pr.blocks.every(has)).map((pr) => (
          <button key={pr.id} className={`choice ${preset === pr.id ? "main" : ""}`} disabled={busy} onClick={() => choose(pr.id)}>
            <b>{__(pr.title)}</b>
            <span>{__(pr.text)}</span>
            {pr.blocks.length > 0 && <small className="muted">{__("Блоки:")}{" "}{pr.blocks.map((id) => __(list.find((b) => b.id === id)?.title ?? id)).join(", ")}</small>}
          </button>
        ))}
      </div>
      {preset === "custom" && (
        <ul className="checks block-checks">
          {list.map((b) => (
            <li key={b.id}>
              <label>
                <input
                  type="checkbox"
                  disabled={b.stub}
                  checked={!b.stub && sel.includes(b.id)}
                  onChange={(e) => setSel(e.target.checked ? [...sel, b.id] : sel.filter((x) => x !== b.id))}
                />{" "}
                <b>{__(b.title)}</b> {b.stub && <span className="muted">{__("(скоро)")}</span>}
                <br />
                <small className="muted">{__(b.description)}</small>
              </label>
            </li>
          ))}
        </ul>
      )}
      {preset && (
        <div className="btns">
          <button className="btn primary" disabled={busy || !sel.length} onClick={install}>
            {busy ? __("Подключаю…") : __("Дальше")}
          </button>
        </div>
      )}
    </>
  );
}

interface ThemeCard {
  id: string;
  title: string;
  description: string;
  swatch: { bg: string; surface: string; text: string; accent: string };
}

function ThemeStep({ busy, run, onNext }: StepProps) {
  const [themes, setThemes] = useState<ThemeCard[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => {
    api("themes").then((t) => {
      setThemes(t);
      setSel(t[0]?.id ?? null);
    });
  }, []);
  if (!themes) return <p className="muted">{__("Загрузка…")}</p>;
  return (
    <>
      <h2>{__("Как будет выглядеть сайт?")}</h2>
      <p className="muted">{__("Выберите стиль. Цвета, шрифты и логотип потом меняются в «Оформлении» - там же можно выбрать другой стиль.")}</p>
      <div className="theme-pick">
        {themes.map((t) => (
          <button key={t.id} className={`theme-pick-card ${sel === t.id ? "sel" : ""}`} onClick={() => setSel(t.id)}>
            <div className="tp-mini" style={{ background: t.swatch.bg, color: t.swatch.text }}>
              <div className="tp-head" style={{ justifyContent: t.id === "warm" ? "center" : "space-between" }}>
                <i style={{ background: t.swatch.text }} />
                {t.id !== "warm" && <i style={{ background: t.swatch.text, opacity: 0.35, width: 60 }} />}
              </div>
              <div className="tp-grid">
                {[0, 1, 2].map((k) => (
                  <div key={k} style={{ background: t.swatch.surface, borderRadius: t.id === "warm" ? 10 : t.id === "dark" ? 2 : 5 }}>
                    <b style={{ background: t.swatch.accent }} />
                  </div>
                ))}
              </div>
            </div>
            <b>{__(t.title)}</b>
            <small>{__(t.description)}</small>
          </button>
        ))}
      </div>
      <div className="btns">
        <button
          className="btn primary"
          disabled={busy || !sel}
          onClick={() =>
            run(async () => {
              await api("theme", { theme: sel, accent: null, logo: null, footer: "" });
              onNext();
            })
          }
        >
          {__("Дальше")}
        </button>
      </div>
    </>
  );
}

function FinishStep({ busy, run }: Omit<StepProps, "onNext">) {
  return (
    <>
      <h2>{__("Всё готово!")}</h2>
      <p>{__("Сайт уже работает. В админке слева меню: «Страницы» - тексты и секции, «Оформление» - вид сайта, «Настройки сайта» - название и контакты.")}</p>
      <button
        className="btn primary"
        disabled={busy}
        onClick={() =>
          run(async () => {
            await api("finish", {});
            window.location.href = "/admin";
          })
        }
      >
        {__("Открыть админку")}
      </button>
    </>
  );
}
