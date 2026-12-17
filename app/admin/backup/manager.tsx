"use client";
import { __ } from "@/core/i18n/admin";
import { useCallback, useEffect, useRef, useState } from "react";
import UploadProgress from "@/core/ui/upload-progress";
import { sendForm } from "@/core/ui/upload";

interface Saved {
  file: string;
  size: number;
  created_at: string;
}
interface Info {
  created_at: string;
  app_version: string | null;
  counts: { blocks: number; records: number; pages: number; users: number; media: number };
  has_keys: boolean;
  newer: boolean;
}
interface Job {
  running: boolean;
  ok: boolean | null;
  url: string | null;
  lines: { t: number; kind: "step" | "info" | "error" | "ok"; text: string }[];
}
interface DeploySaved {
  host: string;
  port: number;
  user: string;
  domain: string | null;
  fingerprint?: string;
  last_at?: string;
  last_ok?: boolean;
}

const mb = (n: number) => (n < 1024 * 1024 ? __("{0} КБ", { 0: Math.max(1, Math.round(n / 1024)) }) : __("{0} МБ", { 0: (n / 1024 / 1024).toFixed(1) }));
const when = (s: string) => new Date(s).toLocaleString("ru-RU");

async function download(body: unknown, fallbackName: string) {
  const res = await fetch("/api/backup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? __("Ошибка {0}", { 0: res.status }));
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Копии данных и перенос сайта на сервер. */
export default function BackupManager() {
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const say = (ok: boolean, text: string) => setNote({ ok, text });
  return (
    <main className="install notify-page">
      <h1>{__("Копии и сервер")}</h1>
      {note && <div className={note.ok ? "ok" : "err"}>{note.text}</div>}
      <Online />
      <Backups say={say} />
      <details className="deploy-more">
        <summary>{__("Дополнительно: перенос и обновление на своём сервере по SSH")}</summary>
        <Deploy />
      </details>
    </main>
  );
}

/** Как выложить сайт в интернет: стандартный путь для любого хостинга. */
function Online() {
  return (
    <>
      <h2>{__("Сайт в интернете")}</h2>
      <div className="notify-card online-steps">
        <p className="muted">{__("Сайт, сделанный на этом компьютере, переезжает на хостинг как есть - в три шага:")}</p>
        <ol>
          <li>{__("Скачайте копию ниже (с ключами - если подключали ИИ, Telegram или оплату).")}</li>
          <li>
            {__("Поставьте CMS на хостинг одним из способов:")}
            <ul>
              <li>{__("бесплатно - Render.com: репозиторий с CMS, тип «Docker», база PostgreSQL (бесплатно - neon.tech);")}</li>
              <li>{__("свой сервер (VPS) с Docker - команда «docker compose up -d» в папке CMS;")}</li>
              <li>{__("хостинг с поддержкой Node.js (панель «Node.js App») - распакуйте готовый архив сервера и укажите файл запуска server.js.")}</li>
            </ul>
          </li>
          <li>{__("Откройте адрес сайта - запустится установка. На первом шаге подключите базу, на втором выберите «Перенести его из копии» и загрузите файл.")}</li>
        </ol>
        <p className="muted">
          {__("Требования: Node.js 22 или новее, от 512 МБ памяти, база PostgreSQL или папка на диске, которая не стирается. Установщик сам проверит сервер и подскажет, чего не хватает. Подробно - в файле docs/install.md.")}
        </p>
        <p className="muted">{__("Дальше сайт правится прямо на хостинге, в его админке. Если что-то меняли на компьютере - перенесите снова копией.")}</p>
        <TickUrl />
      </div>
    </>
  );
}

/** Адрес такта для cron хостинга: там, где сайт засыпает без посетителей, задания по времени всё равно выполнятся. */
function TickUrl() {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => setUrl(`${location.origin}/api/system/tick`), []);
  return (
    <div className="tick-url">
      <span className="muted">{__("Cron хостинга, раз в 5-15 мин:")}</span>
      <code>{url}</code>
      <button type="button" className="btn sm" onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true))}>
        {copied ? __("Скопировано") : __("Копировать")}
      </button>
    </div>
  );
}

function Backups({ say }: { say: (ok: boolean, t: string) => void }) {
  const [saved, setSaved] = useState<Saved[]>([]);
  const [withKeys, setWithKeys] = useState(false);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [rpw, setRpw] = useState("");
  // Ход загрузки и ошибка - прямо у поля файла, а не вверху страницы.
  const [up, setUp] = useState<{ done: number; after: string } | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const load = useCallback(() => fetch("/api/backup").then((r) => r.json()).then((d) => setSaved(d.saved ?? [])), []);
  useEffect(() => {
    load();
  }, [load]);

  const restoreDone = (r: { rows: number; uploads: number }) => {
    say(true, __("Восстановлено: записей в базе {0}, картинок {1}. Сейчас откроется вход - войдите логином и паролем из копии.", { 0: r.rows, 1: r.uploads }));
    // Сообщение - вверху страницы: показываем его, пока не открылся вход.
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => (location.href = "/admin"), 3500);
  };

  return (
    <>
      <h2>{__("Резервная копия")}</h2>
      <p className="muted">
        {__("Все данные сайта в одном файле: блоки, записи, страницы, пользователи, настройки, картинки. Сохраните его на флешку или в облако. Каждый день копия делается и сама (хранятся последние 7, на этом компьютере).")}
      </p>
      <div className="notify-card">
        <label className="check">
          <input type="checkbox" checked={withKeys} onChange={(e) => setWithKeys(e.target.checked)} />{" "}{__("Включить ключи (ИИ, Telegram, почта) - защищу копию паролем")}
        </label>
        {withKeys && (
          <label className="field">
            <span>{__("Пароль копии (не короче 8 символов; без него ключи из копии не достать)")}</span>
            <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </label>
        )}
        <div className="btns">
          <button
            className="btn primary"
            disabled={busy || (withKeys && pw.length < 8)}
            onClick={async () => {
              setBusy(true);
              try {
                await download({ op: "create", password: withKeys ? pw : null }, "cms.cmsbackup");
                say(true, __("Копия скачана"));
              } catch (e) {
                say(false, (e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? __("Готовлю…") : __("Скачать копию")}
          </button>
        </div>
      </div>

      <h2>{__("Восстановить из копии")}</h2>
      <div className="notify-card">
        <p className="muted small">{__("Данные сайта заменятся данными из копии. Перед этим я сам сохраню нынешнее состояние - его можно вернуть из списка ниже.")}</p>
        <input
          ref={input}
          type="file"
          accept=".cmsbackup"
          disabled={!!up}
          onChange={async (e) => {
            const f = e.target.files?.[0] ?? null;
            setFile(f);
            setInfo(null);
            setFileErr(null);
            if (!f) return;
            const fd = new FormData();
            fd.append("file", f);
            fd.append("op", "inspect");
            setUp({ done: 0, after: __("Проверяю копию…") });
            try {
              const r = await sendForm<{ ok?: boolean; info?: Info; error?: string }>("/api/backup", fd, (done) => setUp((u) => u && { ...u, done }), __("Нет связи с сервером"));
              if (r.data.ok && r.data.info) setInfo(r.data.info);
              else setFileErr(r.data.error ?? __("Ошибка {0}", { 0: r.status }));
            } catch (er) {
              setFileErr((er as Error).message);
            } finally {
              setUp(null);
            }
          }}
        />
        {up && file && <UploadProgress file={file} done={up.done} after={up.after} />}
        {fileErr && <div className="err small">{fileErr}</div>}
        {info && file && !up && (
          <>
            <div>
              {__("Копия от")}{" "}<b>{when(info.created_at)}</b>
              {info.app_version ? ` (CMS ${info.app_version})` : ""}{__(": блоков")}{" "}{info.counts.blocks}{__(", записей")}{" "}{info.counts.records}{__(", страниц")}{" "}{info.counts.pages}{__(", пользователей")}{" "}{info.counts.users}{__(", картинок")}{" "}{info.counts.media}.
            </div>
            {info.newer && <div className="err">{__("Копия из более новой версии CMS - сначала обновите CMS.")}</div>}
            {info.has_keys && (
              <label className="field">
                <span>{__("Пароль копии (в ней есть ключи)")}</span>
                <input type="password" value={rpw} onChange={(e) => setRpw(e.target.value)} />
              </label>
            )}
            <div className="btns">
              <button
                className="btn danger"
                disabled={busy || info.newer || (info.has_keys && !rpw)}
                onClick={async () => {
                  if (!confirm(__("Заменить данные сайта данными из копии?"))) return;
                  setBusy(true);
                  setFileErr(null);
                  const fd = new FormData();
                  fd.append("file", file);
                  fd.append("password", rpw);
                  setUp({ done: 0, after: __("Восстанавливаю данные… Это может занять минуту, не закрывайте страницу.") });
                  try {
                    const r = await sendForm<{ ok?: boolean; error?: string; rows: number; uploads: number }>("/api/backup", fd, (done) => setUp((u) => u && { ...u, done }), __("Нет связи с сервером"));
                    if (r.data.ok) restoreDone(r.data);
                    else setFileErr(r.data.error ?? __("Ошибка {0}", { 0: r.status }));
                  } catch (er) {
                    setFileErr((er as Error).message);
                  } finally {
                    setUp(null);
                    setBusy(false);
                  }
                }}
              >
                {__("Восстановить")}
              </button>
            </div>
          </>
        )}
      </div>

      <h2>{__("Сохранённые копии на этом компьютере")}</h2>
      {!saved.length ? (
        <p className="muted">{__("Пока нет - первая автокопия появится в течение часа после запуска.")}</p>
      ) : (
        <table className="users">
          <tbody>
            {saved.map((s) => (
              <tr key={s.file}>
                <td>
                  {when(s.created_at)} <span className="muted">· {s.file.startsWith("auto") ? __("автокопия") : __("перед восстановлением")} · {mb(s.size)}</span>
                </td>
                <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                  <a className="btn sm" href={`/api/backup?file=${encodeURIComponent(s.file)}`}>
                    {__("Скачать")}
                  </a>{" "}
                  <button
                    className="btn sm danger"
                    disabled={busy}
                    onClick={async () => {
                      if (!confirm(__("Вернуть данные на {0}? Нынешние данные заменятся (их копия сохранится).", { 0: when(s.created_at) }))) return;
                      setBusy(true);
                      const r = await fetch("/api/backup", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({ op: "restore_saved", file: s.file }),
                      }).then((x) => x.json());
                      setBusy(false);
                      if (r.ok) restoreDone(r);
                      else say(false, r.error ?? __("Ошибка"));
                    }}
                  >
                    {__("Вернуть")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p>
        <button
          className="btn sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await fetch("/api/backup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "save" }) }).then((x) =>
              x.json()
            );
            setBusy(false);
            if (r.ok) load();
            else say(false, r.error ?? __("Ошибка"));
          }}
        >
          {__("Сохранить копию сейчас")}
        </button>
      </p>
    </>
  );
}

function Deploy() {
  const [saved, setSaved] = useState<DeploySaved | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [f, setF] = useState({ host: "", port: "22", user: "root", password: "", domain: "", mode: "full" as "full" | "update" });
  // Ключ SSH (Oracle, AWS, Google выдают вход по ключу, а не по паролю): читается из файла, не сохраняется.
  const [key, setKey] = useState<{ name: string; text: string } | null>(null);
  const [errors, setErrors] = useState<{ field: string; message: string }[]>([]);
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  const poll = useCallback(async () => {
    const d = await fetch("/api/deploy").then((r) => r.json());
    setJob(d.job);
    return d as { job: Job | null; saved: DeploySaved | null };
  }, []);
  useEffect(() => {
    poll().then((d) => {
      if (d.saved) {
        setSaved(d.saved);
        setF((x) => ({ ...x, host: d.saved!.host, port: String(d.saved!.port), user: d.saved!.user, domain: d.saved!.domain ?? "", mode: "update" }));
      }
    });
  }, [poll]);
  useEffect(() => {
    if (!job?.running) return;
    const t = setInterval(poll, 1500);
    return () => clearInterval(t);
  }, [job?.running, poll]);
  useEffect(() => {
    logRef.current?.scrollTo(0, logRef.current.scrollHeight);
  }, [job?.lines.length]);

  const body = (op: string) => ({ op, host: f.host, port: Number(f.port), user: f.user, password: f.password, private_key: key?.text ?? "", domain: f.domain, mode: f.mode });
  const post = (op: string) => fetch("/api/deploy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body(op)) }).then((r) => r.json());
  const err = (k: string) => errors.find((e) => e.field === k)?.message;
  const inp = (k: keyof typeof f, label: string, ph = "", type = "text") => (
    <label className="field">
      <span>{label}</span>
      <input type={type} autoComplete={type === "password" ? "off" : "on"} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      {err(k) && <em className="err-text">{err(k)}</em>}
    </label>
  );

  return (
    <>
      <p className="muted">
        {__("Для своего сервера с Linux (Ubuntu или Debian) и доступом по SSH. CMS сама ставит нужные программы, переносит сайт и данные, включает HTTPS, а потом обновляет программу одной кнопкой. Сервер у всех разный - если что-то не получится, ставьте обычным способом выше.")}
      </p>
      <div className="notify-card">
        <div className="row2">
          {inp("host", __("Адрес сервера (IP)"), "203.0.113.10")}
          {inp("port", __("Порт SSH"), "22")}
        </div>
        <div className="row2">
          {inp("user", __("Логин"), "root")}
          {inp("password", key ? __("Пароль (не нужен, если вход по ключу)") : __("Пароль (не сохраняется)"), "", "password")}
        </div>
        <label className="field">
          <span>{__("Или файл ключа SSH - если хостинг дал ключ вместо пароля (Oracle, AWS, Google)")}</span>
          {key ? (
            <span className="row-inline">
              <b>{key.name}</b>
              <button type="button" className="btn sm" onClick={() => setKey(null)}>
                {__("Убрать")}
              </button>
            </span>
          ) : (
            <input
              type="file"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) setKey({ name: file.name, text: (await file.text()).slice(0, 20000) });
                e.target.value = "";
              }}
            />
          )}
          {key && f.user === "root" && <small className="muted">{__("У Oracle и AWS логин обычно ubuntu (для образа Ubuntu), а не root.")}</small>}
          {err("private_key") && <em className="err-text">{err("private_key")}</em>}
        </label>
        {inp("domain", __("Домен (необязательно)"), "moy-servis.pl")}
        <small className="muted">
          {__("С доменом будет https:// и замочек. Перед этим у регистратора домена добавьте запись A с адресом сервера. Без домена сайт откроется по IP, без замочка.")}
        </small>
        <label className="check">
          <input type="radio" checked={f.mode === "full"} onChange={() => setF({ ...f, mode: "full" })} />{" "}{__("Программа и данные с этого компьютера")}
          {saved ? __(" (данные на сервере заменятся!)") : ""}
        </label>
        <label className="check">
          <input type="radio" checked={f.mode === "update"} onChange={() => setF({ ...f, mode: "update" })} />{" "}{__("Только обновить программу (заявки и записи на сервере останутся)")}
        </label>
        {check && <div className={check.ok ? "ok" : "err"}>{check.text}</div>}
        <div className="btns">
          <button
            className="btn"
            disabled={busy || job?.running}
            onClick={async () => {
              setBusy(true);
              setCheck(null);
              const r = await post("check");
              setBusy(false);
              setErrors(r.errors ?? []);
              if (r.errors) return;
              setCheck(r.ok ? { ok: true, text: __("Подключение есть: {0}", { 0: r.info }) } : { ok: false, text: r.error });
            }}
          >
            {busy ? __("Проверяю…") : __("Проверить подключение")}
          </button>
          <button
            className="btn primary"
            disabled={busy || job?.running}
            onClick={async () => {
              if (f.mode === "full" && saved && !confirm(__("Данные на сервере заменятся данными с этого компьютера. Продолжить?"))) return;
              const r = await post("start");
              setErrors(r.errors ?? []);
              if (r.ok) {
                setF((x) => ({ ...x, password: "" }));
                setJob(r.job);
              } else if (r.error) setCheck({ ok: false, text: r.error });
            }}
          >
            {job?.running ? __("Переношу…") : __("Перенести")}
          </button>
          {saved?.fingerprint && (
            <button
              className="btn sm"
              title={__("Нужно, если сервер переустановили и его ключ сменился")}
              onClick={async () => {
                if (!confirm(__("Забыть ключ сервера? Делайте это, только если сервер переустанавливали."))) return;
                await post("forget");
                setSaved({ ...saved, fingerprint: undefined });
              }}
            >
              {__("Забыть сервер")}
            </button>
          )}
        </div>
        {saved?.last_at && !job && (
          <small className="muted">
            {__("Последний перенос:")}{" "}{when(saved.last_at)}{" "}{__("на")}{" "}{saved.host} - {saved.last_ok ? __("успешно") : __("с ошибкой")}
          </small>
        )}
      </div>
      {job && (
        <div className="deploy-log" ref={logRef}>
          {job.lines.map((l, i) => (
            <div key={i} className={`dl-${l.kind}`}>
              {l.kind === "step" ? "▸ " : l.kind === "ok" ? "✓ " : l.kind === "error" ? "✗ " : "  "}
              {l.text}
            </div>
          ))}
          {job.running && <div className="dl-info">…</div>}
          {job.ok && job.url && (
            <div className="dl-ok">
              <a href={job.url} target="_blank" rel="noreferrer">
                {__("Открыть сайт")}
              </a>{" "}
              {__("(вход в админку -")}{" "}{job.url}{__("/admin, тем же логином и паролем)")}
            </div>
          )}
        </div>
      )}
    </>
  );
}
