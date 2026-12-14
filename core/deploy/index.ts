import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import dns from "node:dns/promises";
import { spawn } from "node:child_process";
import { Client, type ConnectConfig } from "ssh2";
import { createBackup } from "../backup";
import { getSettings, setSetting, type DeploySettings } from "../db/settings";
import { setupScript } from "./script";

// Перенос на сервер одной кнопкой: подключиться по SSH, собрать пакет, отправить,
// развернуть (скрипт script.ts), перенести данные через защищённый туннель.
// Пароль SSH живёт только в памяти на время переноса и нигде не сохраняется.

export interface DeployInput {
  host: string;
  port: number;
  user: string;
  password: string | null;
  privateKey: string | null;
  domain: string | null;
  /** full - программа и данные с этого компьютера (данные на сервере заменятся); update - только программа */
  mode: "full" | "update";
}

export interface DeployLine {
  t: number;
  kind: "step" | "info" | "error" | "ok";
  text: string;
}
export interface DeployJob {
  id: string;
  running: boolean;
  lines: DeployLine[];
  ok: boolean | null;
  url: string | null;
  started_at: number;
}

const g = globalThis as unknown as { __deploy?: DeployJob };
export const currentJob = (): DeployJob | null => g.__deploy ?? null;

export class DeployError extends Error {}

const HOST = /^[a-z0-9.-]{1,253}$|^\[?[0-9a-f:.]{2,45}\]?$/i;
const USER = /^[a-z_][a-z0-9_.-]{0,31}$/i;
const DOMAIN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export function cleanInput(raw: Record<string, unknown>): { ok: true; input: DeployInput } | { ok: false; errors: { field: string; message: string }[] } {
  const errors: { field: string; message: string }[] = [];
  const host = String(raw.host ?? "").trim().toLowerCase();
  if (!HOST.test(host)) errors.push({ field: "host", message: "Адрес сервера: IP (например 203.0.113.10) или имя" });
  // Внутренний адрес облака (10.x, 172.16-31.x, 192.168.x) из интернета недоступен - частая путаница в консолях облаков.
  else if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host))
    errors.push({ field: "host", message: "Это внутренний адрес сервера - из интернета до него не достучаться. Нужен общедоступный (публичный) IP: он указан на странице сервера у хостинга" });
  const port = Number(raw.port ?? 22);
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push({ field: "port", message: "Порт - число, обычно 22" });
  const user = String(raw.user ?? "").trim();
  if (!USER.test(user)) errors.push({ field: "user", message: "Логин на сервере (обычно root)" });
  const password = typeof raw.password === "string" && raw.password ? raw.password : null;
  let privateKey = typeof raw.private_key === "string" && raw.private_key.includes("PRIVATE KEY") ? raw.private_key.trim() + "\n" : null;
  if (typeof raw.private_key === "string" && raw.private_key && !privateKey) errors.push({ field: "private_key", message: "Это не закрытый ключ SSH: нужен файл, внутри которого «PRIVATE KEY»" });
  // Облака (Oracle и др.) выдают RSA-ключ в формате PKCS#8 («BEGIN PRIVATE KEY»), а SSH-клиент понимает PKCS#1.
  if (privateKey?.includes("BEGIN PRIVATE KEY")) {
    try {
      const k = crypto.createPrivateKey(privateKey);
      if (k.asymmetricKeyType === "rsa") privateKey = k.export({ type: "pkcs1", format: "pem" }).toString();
    } catch {
      errors.push({ field: "private_key", message: "Не удалось прочитать файл ключа" });
    }
  }
  if (!password && !privateKey && !errors.some((e) => e.field === "private_key")) errors.push({ field: "password", message: "Введите пароль от сервера или выберите файл ключа" });
  const d = String(raw.domain ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (d && !DOMAIN.test(d)) errors.push({ field: "domain", message: "Домен вида moy-servis.pl (без http://)" });
  const mode = raw.mode === "update" ? "update" : "full";
  if (errors.length) return { ok: false, errors };
  return { ok: true, input: { host, port, user, password, privateKey, domain: d || null, mode } };
}

// ---------- SSH ----------

const fp = (key: Buffer) => "SHA256:" + crypto.createHash("sha256").update(key).digest("base64").replace(/=+$/, "");

/** Подключиться. Ключ сервера запоминается при первом подключении; если он сменился - отказ (защита от подмены). */
export function connect(input: DeployInput, known: string | undefined, onKey: (f: string) => void): Promise<Client> {
  return new Promise((resolve, reject) => {
    const c = new Client();
    let keyErr: string | null = null;
    const cfg: ConnectConfig = {
      host: input.host.replace(/^\[|\]$/g, ""),
      port: input.port,
      username: input.user,
      readyTimeout: 20000,
      keepaliveInterval: 15000,
      hostVerifier: (key: Buffer) => {
        const f = fp(key);
        if (known && known !== f) {
          keyErr = `Ключ сервера изменился (был ${known}, сейчас ${f}). Если сервер переустанавливали - нажмите «Забыть сервер»; иначе не продолжайте: возможно, это не ваш сервер.`;
          return false;
        }
        onKey(f);
        return true;
      },
      ...(input.privateKey ? { privateKey: input.privateKey } : {}),
      ...(input.password ? { password: input.password, tryKeyboard: true } : {}),
    };
    c.on("keyboard-interactive", (_n, _i, _l, prompts, finish) => finish(prompts.map(() => input.password ?? "")));
    c.on("ready", () => resolve(c));
    c.on("error", (e: Error & { level?: string; code?: string }) => {
      if (keyErr) return reject(new DeployError(keyErr));
      if (e.level === "client-authentication") return reject(new DeployError("Сервер не принял логин или пароль"));
      if (e.code === "ENOTFOUND") return reject(new DeployError("Сервер с таким адресом не найден"));
      if (e.code === "ECONNREFUSED") return reject(new DeployError("Сервер отказал в подключении - проверьте адрес и порт SSH"));
      if (e.code === "ETIMEDOUT" || /timed out/i.test(e.message)) return reject(new DeployError("Сервер не отвечает - проверьте адрес"));
      reject(new DeployError("Не удалось подключиться: " + e.message));
    });
    c.connect(cfg);
  });
}

/** Выполнить команду; stdin - что отправить на вход. Строки вывода - в onLine. */
export function run(c: Client, cmd: string, opts: { stdin?: string; onLine?: (l: string) => void } = {}): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    c.exec(cmd, (err, ch) => {
      if (err) return reject(err);
      let out = "";
      let buf = "";
      const feed = (d: Buffer) => {
        const s = d.toString("utf8");
        out += s;
        buf += s;
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          opts.onLine?.(buf.slice(0, i).replace(/\r$/, ""));
          buf = buf.slice(i + 1);
        }
      };
      ch.on("data", feed);
      ch.stderr.on("data", feed);
      ch.on("close", (code: number | null) => {
        if (buf) opts.onLine?.(buf);
        resolve({ code: code ?? 1, out });
      });
      if (opts.stdin !== undefined) ch.end(opts.stdin);
    });
  });
}

function upload(c: Client, local: string, remote: string, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    c.sftp((err, sftp) => {
      if (err) return reject(err);
      let last = -1;
      sftp.fastPut(local, remote, { step: (done: number, _c: number, total: number) => {
        const pct = Math.floor((done / total) * 100);
        if (pct >= last + 10) onProgress((last = pct));
      } }, (e) => {
        sftp.end();
        if (e) reject(new DeployError("Не удалось отправить файл на сервер: " + e.message));
        else resolve();
      });
    });
  });
}

/** HTTP-запрос к сайту на сервере через SSH-туннель (снаружи этот адрес недоступен). */
async function tunnelPost(c: Client, pathname: string, body: Buffer, headers: Record<string, string>): Promise<{ status: number; text: string }> {
  const ch = await new Promise<import("node:stream").Duplex>((resolve, reject) =>
    c.forwardOut("127.0.0.1", 0, "127.0.0.1", 3000, (err, stream) => (err ? reject(err) : resolve(stream)))
  );
  // Канал SSH - поток, но не сокет: http-клиент вызывает у сокета эти методы.
  const sock = ch as unknown as Record<string, unknown>;
  for (const m of ["setTimeout", "setNoDelay", "setKeepAlive", "ref", "unref"]) if (typeof sock[m] !== "function") sock[m] = () => ch;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        method: "POST",
        path: pathname,
        headers: { ...headers, host: "127.0.0.1:3000", connection: "close", "content-type": "application/octet-stream", "content-length": String(body.length) },
        createConnection: () => ch as unknown as import("node:net").Socket,
      },
      (res) => {
        let t = "";
        res.setEncoding("utf8");
        res.on("data", (d) => (t += d));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text: t }));
      }
    );
    req.setTimeout(10 * 60_000, () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end(body);
  });
}

// ---------- пакет ----------

function sh(cmd: string, args: string[], cwd: string, onLine: (l: string) => void): Promise<number> {
  return new Promise((resolve) => {
    // shell нужен в Windows только для npm (npm.cmd); tar.exe запускается напрямую.
    const p = spawn(cmd, args, { cwd, shell: process.platform === "win32" && cmd === "npm", env: { ...process.env, NODE_ENV: "production" } });
    const feed = (d: Buffer) => d.toString("utf8").split(/\r?\n/).filter(Boolean).forEach(onLine);
    p.stdout.on("data", feed);
    p.stderr.on("data", feed);
    p.on("error", () => resolve(127));
    p.on("close", (code) => resolve(code ?? 1));
  });
}

/** Проверка файла во время работы (сборщику не нужно включать эти пути в пакет). */
const exists = (p: string) => fs.existsSync(/*turbopackIgnore: true*/ p);

/** Собрать пакет программы (tar.gz). Если CMS сама запущена из сборки - берётся она, иначе запускается сборка. */
async function makeBundle(log: (k: DeployLine["kind"], t: string) => void): Promise<string> {
  const cwd = process.cwd();
  let dir: string;
  const testDir = process.env.NODE_ENV === "test" ? process.env.CMS_DEPLOY_BUNDLE_DIR : undefined;
  if (testDir) dir = testDir;
  // server.js из готовой сборки задаёт эту переменную; при `npm run dev` её нет.
  else if (process.env.__NEXT_PRIVATE_STANDALONE_CONFIG) {
    dir = cwd; // уже готовая сборка (CMS запущена через node server.js)
  } else {
    log("step", "Сборка программы (1-3 минуты)");
    const tail: string[] = [];
    const code = await sh("npm", ["run", "build"], cwd, (l) => {
      tail.push(l);
      if (tail.length > 15) tail.shift();
    });
    if (code !== 0) {
      tail.forEach((l) => log("error", l));
      throw new DeployError("Сборка не удалась - подробности выше");
    }
    dir = path.join(cwd, ".next", "standalone");
    fs.cpSync(/*turbopackIgnore: true*/ path.join(cwd, ".next", "static"), path.join(dir, ".next", "static"), { recursive: true });
    if (exists(path.join(cwd, "public"))) fs.cpSync(/*turbopackIgnore: true*/ path.join(cwd, "public"), path.join(dir, "public"), { recursive: true });
  }
  // Данные, ключи и локальные настройки в пакет не попадают никогда.
  const entries = fs.readdirSync(/*turbopackIgnore: true*/ dir).filter((e) => !["data", "release", ".env", ".env.local"].includes(e) && !e.startsWith(".env"));
  if (!entries.includes("server.js")) throw new DeployError("Сборка неполная: нет server.js");
  const out = path.join(os.tmpdir(), `cms-bundle-${Date.now()}.tgz`);
  log("step", "Упаковка");
  // В Windows - встроенный tar.exe (GNU tar из Git не понимает пути вида C:\...).
  const winTar = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  const tar = process.platform === "win32" && fs.existsSync(winTar) ? winTar : "tar";
  const code = await sh(tar, ["-czf", out, ...entries], dir, () => {});
  if (code !== 0 || !fs.existsSync(out)) throw new DeployError("Не удалось упаковать программу (нужна программа tar - в Windows 10/11 она встроена)");
  log("info", `Пакет: ${(fs.statSync(out).size / 1024 / 1024).toFixed(1)} МБ`);
  return out;
}

// ---------- перенос ----------

export async function checkConnection(input: DeployInput): Promise<{ ok: true; info: string; fingerprint: string } | { ok: false; error: string }> {
  const saved = (await getSettings()).deploy;
  const known = saved && saved.host === input.host && saved.port === input.port ? saved.fingerprint : undefined;
  let fingerprint = "";
  let c: Client | null = null;
  try {
    c = await connect(input, known, (f) => (fingerprint = f));
    const sudo = input.user === "root" ? "" : input.password ? "sudo -S -p '' " : "sudo -n ";
    const r = await run(c, `${sudo}sh -c 'echo ROOT=$(id -u); uname -sm; (. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME"); df -Pm / | awk "NR==2{print \\$4}"'`, {
      stdin: sudo.includes("-S") ? input.password + "\n" : undefined,
    });
    if (!/ROOT=0/.test(r.out)) return { ok: false, error: "Подключились, но нет прав администратора: войдите как root или пользователь с sudo" };
    const lines = r.out.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("ROOT="));
    if (!/^Linux/.test(lines[0] ?? "")) return { ok: false, error: "Это не Linux-сервер" };
    return { ok: true, info: `${lines[1] ?? lines[0]}, свободно ${lines[2] ?? "?"} МБ`, fingerprint };
  } catch (e) {
    return { ok: false, error: e instanceof DeployError ? e.message : "Не удалось подключиться" };
  } finally {
    c?.end();
  }
}

/** Запустить перенос в фоне. Ход - в currentJob(). */
export function startDeploy(input: DeployInput): DeployJob {
  if (g.__deploy?.running) throw new DeployError("Перенос уже идёт");
  const job: DeployJob = { id: crypto.randomUUID(), running: true, lines: [], ok: null, url: null, started_at: Date.now() };
  g.__deploy = job;
  const log = (kind: DeployLine["kind"], text: string) => {
    job.lines.push({ t: Date.now(), kind, text });
    if (job.lines.length > 400) job.lines.splice(0, job.lines.length - 400);
  };
  void (async () => {
    let c: Client | null = null;
    let bundle: string | null = null;
    const saved = (await getSettings()).deploy;
    const known = saved && saved.host === input.host && saved.port === input.port ? saved.fingerprint : undefined;
    let fingerprint = known;
    const remember = async (ok: boolean) =>
      setSetting("deploy", {
        host: input.host,
        port: input.port,
        user: input.user,
        domain: input.domain,
        fingerprint,
        last_at: new Date().toISOString(),
        last_ok: ok,
      } satisfies DeploySettings);
    try {
      if (input.domain) {
        const [a, b] = await Promise.all([dns.lookup(input.domain).catch(() => null), dns.lookup(input.host.replace(/^\[|\]$/g, "")).catch(() => null)]);
        if (!a) log("info", `Домен ${input.domain} пока никуда не указывает. Сайт заработает по нему, когда в настройках домена будет запись A на ${input.host}.`);
        else if (b && a.address !== b.address) log("info", `Домен ${input.domain} указывает на ${a.address}, а не на этот сервер (${b.address}). Исправьте запись A у регистратора - сертификат HTTPS выпустится после этого.`);
      }
      log("step", `Подключение к ${input.user}@${input.host}`);
      c = await connect(input, known, (f) => {
        if (!known) log("info", `Ключ сервера запомнен: ${f}`);
        fingerprint = f;
      });
      bundle = await makeBundle(log);
      const remoteBundle = `/tmp/cms-bundle-${crypto.randomBytes(6).toString("hex")}.tgz`;
      log("step", "Отправка на сервер");
      await upload(c, bundle, remoteBundle, (pct) => log("info", `отправлено ${pct}%`));

      const token = crypto.randomBytes(32).toString("hex");
      const script = setupScript({
        nodeVersion: process.versions.node,
        bundle: remoteBundle,
        release: new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-"),
        domain: input.domain,
        tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
      });
      const sudo = input.user === "root" ? "" : input.password ? "sudo -S -p '' " : "sudo -n ";
      let fresh = false;
      let failMsg: string | null = null;
      const r = await run(c, `${sudo}bash -s`, {
        stdin: (sudo.includes("-S") ? input.password + "\n" : "") + script,
        onLine: (l) => {
          if (l.startsWith("@@STEP ")) log("step", l.slice(7));
          else if (l.startsWith("@@FAIL ")) failMsg ??= l.slice(7);
          else if (l.startsWith("@@FRESH ")) fresh = l.endsWith("1");
          else if (l.startsWith("@@LOG ")) log("error", l.slice(6));
        },
      });
      if (r.code !== 0 || !r.out.includes("@@OK")) {
        if (!failMsg && /sudo/.test(r.out)) failMsg = "Нет прав администратора (sudo не принял пароль)";
        throw new DeployError(failMsg ?? "Настройка сервера не удалась");
      }

      if (input.mode === "full" || fresh) {
        if (fresh && input.mode === "update") log("info", "На сервере ещё нет данных - переношу данные с этого компьютера");
        log("step", "Перенос данных");
        const pw = crypto.randomBytes(24).toString("base64url");
        const data = await createBackup({ password: pw });
        log("info", `Данные: ${data.length < 1048576 ? Math.max(1, Math.round(data.length / 1024)) + " КБ" : (data.length / 1048576).toFixed(1) + " МБ"}`);
        let res: { status: number; text: string } | null = null;
        for (let i = 0; i < 5 && !res; i++) {
          res = await tunnelPost(c, "/api/system/receive", data, { "x-deploy-token": token, "x-backup-password": pw }).catch(() => null);
          if (!res) await new Promise((s) => setTimeout(s, 3000));
        }
        if (!res) throw new DeployError("Сайт на сервере не принял данные (нет ответа)");
        const body = JSON.parse(res.text || "{}");
        if (res.status !== 200 || !body.ok) throw new DeployError("Сайт на сервере не принял данные: " + (body.error ?? `ошибка ${res.status}`));
        log("info", `Перенесено записей: ${body.rows}, картинок: ${body.uploads}`);
      }
      job.url = input.domain ? `https://${input.domain}` : `http://${input.host}`;
      log("ok", `Готово! Сайт: ${job.url}${input.domain ? "" : " (без домена - обычное http, без замочка)"}`);
      job.ok = true;
      await remember(true);
    } catch (e) {
      job.ok = false;
      log("error", e instanceof DeployError ? e.message : "Ошибка: " + (e as Error).message);
      if (!(e instanceof DeployError)) console.error("[deploy]", e);
      await remember(false).catch(() => {});
    } finally {
      c?.end();
      if (bundle) fs.rmSync(bundle, { force: true });
      job.running = false;
    }
  })();
  return job;
}

export async function forgetServer() {
  const s = (await getSettings()).deploy;
  if (s) await setSetting("deploy", { ...s, fingerprint: undefined });
}
