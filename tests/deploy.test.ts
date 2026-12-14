import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Server, utils } from "ssh2";
import { useTestDb } from "./db";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }), headers: async () => new Headers() }));

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cms-deploy-test-"));
process.env.CMS_DATA_DIR = path.join(DIR, "data");
process.env.SECRETS_KEY = crypto.randomBytes(32).toString("base64");

const { setupScript, shq } = await import("@/core/deploy/script");
const deploy = await import("@/core/deploy");

describe("скрипт сервера", () => {
  it("значения экранируются; синтаксис bash верный", () => {
    expect(shq("it's")).toBe(`'it'\\''s'`);
    const s = setupScript({ nodeVersion: "26.13.0", bundle: "/tmp/b.tgz", release: "2026-12-13-10-00-00", domain: "moy-servis.pl", tokenHash: "ab" });
    expect(s).toContain(`DOMAIN='moy-servis.pl'`);
    const evil = setupScript({ nodeVersion: "1", bundle: "/tmp/x", release: "r", domain: "a'; rm -rf / #", tokenHash: "x" });
    expect(evil).toContain(`DOMAIN='a'\\''; rm -rf / #'`);
    const f = path.join(DIR, "setup.sh");
    fs.writeFileSync(f, s);
    execFileSync("bash", ["-n", f]); // бросит исключение при синтаксической ошибке
  });

  it("проверка введённого", () => {
    const bad = deploy.cleanInput({ host: "http://x y", port: 70000, user: "1 2", password: "", domain: "http://" });
    expect(bad.ok ? [] : bad.errors.map((e) => e.field)).toEqual(["host", "port", "user", "password"]);
    const ok = deploy.cleanInput({ host: "203.0.113.10", user: "root", password: "p", domain: "https://Moy-Servis.pl/" });
    expect(ok).toMatchObject({ ok: true, input: { host: "203.0.113.10", port: 22, domain: "moy-servis.pl", mode: "full" } });
  });
});

describe("перенос (поддельный SSH-сервер)", () => {
  useTestDb();
  let ssh: Server;
  let sshPort = 0;
  let app: http.Server;
  let appPort = 0;
  const commands: string[] = [];
  const scripts: string[] = [];
  const files = new Map<string, Buffer>();
  const received: { headers: http.IncomingHttpHeaders; size: number }[] = [];
  let hostKey = utils.generateKeyPairSync("ed25519").private;

  const startSsh = () =>
    new Promise<void>((resolve) => {
      ssh = new Server({ hostKeys: [hostKey] }, (client) => {
        client.on("error", () => {}); // клиент сам оборвал связь (например, отказался от ключа)
        client.on("authentication", (ctx) => {
          if (ctx.method === "password" && ctx.username === "root" && ctx.password === "good-pass") ctx.accept();
          else ctx.reject(["password"]);
        });
        client.on("ready", () => {
          client.on("session", (acceptSession) => {
            const session = acceptSession();
            session.on("exec", (accept, _r, info) => {
              const ch = accept();
              commands.push(info.command);
              if (info.command.startsWith("sh -c")) {
                ch.write("ROOT=0\nLinux x86_64\nUbuntu 24.04 LTS\n15000\n");
                ch.exit(0);
                ch.end();
              } else if (info.command === "bash -s") {
                let stdin = "";
                ch.on("data", (d: Buffer) => (stdin += d.toString("utf8")));
                ch.on("end", () => {
                  scripts.push(stdin);
                  ch.write("@@STEP Проверка сервера\n@@FRESH 1\n@@STEP Новая версия сайта\n@@STEP Запуск сайта\n@@OK\n");
                  ch.exit(0);
                  ch.end();
                });
              } else {
                ch.exit(127);
                ch.end();
              }
            });
            session.on("sftp", (acceptSftp) => {
              const sftp = acceptSftp();
              const open = new Map<number, { name: string; chunks: Buffer[] }>();
              let n = 0;
              const OK = utils.sftp.STATUS_CODE.OK;
              sftp.on("OPEN", (id, filename) => {
                const h = n++;
                open.set(h, { name: filename, chunks: [] });
                const hb = Buffer.alloc(4);
                hb.writeUInt32BE(h);
                sftp.handle(id, hb);
              });
              sftp.on("WRITE", (id, handle, offset, data) => {
                const f = open.get(handle.readUInt32BE(0))!;
                f.chunks.push(Buffer.from(data));
                sftp.status(id, OK);
              });
              sftp.on("CLOSE", (id, handle) => {
                const f = open.get(handle.readUInt32BE(0));
                if (f) files.set(f.name, Buffer.concat(f.chunks));
                sftp.status(id, OK);
              });
            });
          });
          client.on("tcpip", (accept, _r, info) => {
            if (info.destPort !== 3000) return _r();
            const ch = accept();
            const sock = net.connect(appPort, "127.0.0.1");
            ch.pipe(sock).pipe(ch);
          });
        });
      });
      ssh.listen(0, "127.0.0.1", () => {
        sshPort = (ssh.address() as AddressInfo).port;
        resolve();
      });
    });

  beforeAll(async () => {
    app = http.createServer((req, res) => {
      let size = 0;
      req.on("data", (d: Buffer) => (size += d.length));
      req.on("end", () => {
        received.push({ headers: req.headers, size });
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ok: true, tables: 3, rows: 12, uploads: 0 }));
      });
    });
    await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
    appPort = (app.address() as AddressInfo).port;
    await startSsh();
    // готовая «сборка»: server.js и папка data, которая в пакет попасть не должна
    const b = path.join(DIR, "bundle");
    fs.mkdirSync(path.join(b, "data"), { recursive: true });
    fs.writeFileSync(path.join(b, "server.js"), "console.log('hi')");
    fs.writeFileSync(path.join(b, "package.json"), "{}");
    fs.writeFileSync(path.join(b, "data", "config.json"), '{"secrets_key":"SECRET"}');
    process.env.CMS_DEPLOY_BUNDLE_DIR = b;
  });
  afterAll(() => {
    ssh?.close();
    app.close();
  });

  const input = (over: Record<string, unknown> = {}) => {
    const c = deploy.cleanInput({ host: "127.0.0.1", port: sshPort, user: "root", password: "good-pass", ...over });
    if (!c.ok) throw new Error(JSON.stringify(c.errors));
    return c.input;
  };
  const wait = async () => {
    for (let i = 0; i < 200 && deploy.currentJob()?.running; i++) await new Promise((r) => setTimeout(r, 100));
    return deploy.currentJob()!;
  };

  it("проверка подключения: неверный пароль - понятная ошибка; верный - сведения о сервере", async () => {
    expect(await deploy.checkConnection(input({ password: "wrong" }))).toEqual({ ok: false, error: "Сервер не принял логин или пароль" });
    const r = await deploy.checkConnection(input());
    expect(r).toMatchObject({ ok: true, info: "Ubuntu 24.04 LTS, свободно 15000 МБ" });
  });

  it("перенос: пакет без папки data, скрипт с одноразовым ключом, данные через туннель", async () => {
    deploy.startDeploy(input());
    const job = await wait();
    expect(job.lines.filter((l) => l.kind === "error")).toEqual([]);
    expect(job.ok).toBe(true);
    expect(job.url).toBe("http://127.0.0.1");
    // пакет
    const [[remote, tgz]] = [...files.entries()];
    expect(remote).toMatch(/^\/tmp\/cms-bundle-[0-9a-f]+\.tgz$/);
    const local = path.join(DIR, "got.tgz");
    fs.writeFileSync(local, tgz);
    const list = execFileSync("tar", ["-tzf", "got.tgz"], { cwd: DIR }).toString();
    expect(list).toContain("server.js");
    expect(list).not.toContain("data/");
    // скрипт получил путь к пакету и отпечаток ключа (сам ключ - нет)
    const token = received[0].headers["x-deploy-token"] as string;
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(scripts[0]).toContain(`BUNDLE='${remote}'`);
    expect(scripts[0]).toContain(crypto.createHash("sha256").update(token).digest("hex"));
    expect(scripts[0]).not.toContain(token);
    expect(scripts[0]).not.toContain("good-pass");
    // данные - копия с паролем, переданным только в туннель
    expect(received[0].size).toBeGreaterThan(100);
    expect(received[0].headers["x-backup-password"]).toBeTruthy();
    // сервер запомнен, пароль - нет
    const { getSettings } = await import("@/core/db/settings");
    const saved = (await getSettings()).deploy!;
    expect(saved).toMatchObject({ host: "127.0.0.1", user: "root", last_ok: true });
    expect(saved.fingerprint).toMatch(/^SHA256:/);
    expect(JSON.stringify(saved)).not.toContain("good-pass");
  });

  it("подмена сервера (другой ключ) - отказ; «Забыть сервер» - снова можно", async () => {
    ssh.close();
    hostKey = utils.generateKeyPairSync("ed25519").private;
    await startSsh();
    const { getSettings, setSetting } = await import("@/core/db/settings");
    const s = (await getSettings()).deploy!;
    await setSetting("deploy", { ...s, port: sshPort }); // тот же сервер, новый порт теста
    const r = await deploy.checkConnection(input());
    expect(r.ok ? "" : r.error).toContain("Ключ сервера изменился");
    await deploy.forgetServer();
    expect((await deploy.checkConnection(input())).ok).toBe(true);
  });

  it("ошибка на сервере показывается понятным текстом", async () => {
    const orig = scripts.length;
    ssh.removeAllListeners("connection");
    ssh.on("connection", (client) => {
      client.on("error", () => {});
      client.on("authentication", (ctx) => ctx.accept());
      client.on("ready", () =>
        client.on("session", (a) => {
          const s = a();
          s.on("sftp", (acc) => {
            const sftp = acc();
            const OK = utils.sftp.STATUS_CODE.OK;
            sftp.on("OPEN", (id) => sftp.handle(id, Buffer.from([0, 0, 0, 0])));
            sftp.on("WRITE", (id) => sftp.status(id, OK));
            sftp.on("CLOSE", (id) => sftp.status(id, OK));
          });
          s.on("exec", (acc) => {
            const ch = acc();
            ch.on("data", () => {});
            ch.on("end", () => {
              ch.write("@@STEP Проверка сервера\n@@FAIL Порт 80 или 443 уже занят другой программой\n");
              ch.exit(1);
              ch.end();
            });
          });
        })
      );
    });
    await deploy.forgetServer();
    deploy.startDeploy(input({ mode: "update" }));
    const job = await wait();
    expect(job.ok).toBe(false);
    expect(job.lines.at(-1)).toMatchObject({ kind: "error", text: "Порт 80 или 443 уже занят другой программой" });
    expect(scripts.length).toBe(orig);
  });
});

describe("приём данных на сервере", () => {
  useTestDb({ migrate: false });
  const tokenFile = () => path.join(process.env.CMS_DATA_DIR!, "deploy-token");
  const call = async (headers: Record<string, string>, body: Buffer = Buffer.from("x")) =>
    (await import("@/app/api/system/receive/route")).POST(new Request("http://127.0.0.1:3000/api/system/receive", { method: "POST", headers, body: new Uint8Array(body) }));

  it("без ключа, с чужим ключом, из интернета, с просроченным ключом - 404; с верным - данные восстановлены", async () => {
    const token = crypto.randomBytes(32).toString("hex");
    fs.mkdirSync(process.env.CMS_DATA_DIR!, { recursive: true });
    expect((await call({ "x-deploy-token": token })).status).toBe(404); // файла ключа нет
    fs.writeFileSync(tokenFile(), crypto.createHash("sha256").update(token).digest("hex"));
    expect((await call({ "x-deploy-token": "0".repeat(64) })).status).toBe(404);
    expect((await call({ "x-deploy-token": token, "x-forwarded-for": "1.2.3.4" })).status).toBe(404);
    expect((await call({ "x-deploy-token": token, "x-forwarded-for": "127.0.0.1, 1.2.3.4" })).status).toBe(404);
    const old = new Date(Date.now() - 2 * 3600_000);
    fs.utimesSync(tokenFile(), old, old);
    expect((await call({ "x-deploy-token": token })).status).toBe(404);
    expect(fs.existsSync(tokenFile())).toBe(false); // просроченный удалён

    // настоящая копия с паролем: строится в базе, которую потом «получает» сервер
    const { migrate } = await import("@/core/migrations/runner");
    await migrate();
    const { sql } = await import("@/core/db/pg");
    await sql()`insert into settings (key, value) values ('install_done', 'true'::jsonb), ('project_name', '"Автосервис"'::jsonb) on conflict (key) do nothing`;
    const { createBackup } = await import("@/core/backup");
    const data = await createBackup({ password: "pw-123456789" });
    await sql()`delete from settings`;
    fs.writeFileSync(tokenFile(), crypto.createHash("sha256").update(token).digest("hex"));
    // Next.js сам ставит X-Forwarded-For с адресом соединения - для туннеля это 127.0.0.1
    const res = await call({ "x-deploy-token": token, "x-backup-password": "pw-123456789", "x-forwarded-for": "::ffff:127.0.0.1" }, data);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
    const [p] = await sql()`select value from settings where key = 'project_name'`;
    expect(p.value).toBe("Автосервис");
    expect(fs.existsSync(tokenFile())).toBe(false); // ключ одноразовый
    expect((await call({ "x-deploy-token": token }, data)).status).toBe(404);
  });
});

describe("вход по ключу SSH (Oracle и другие облака)", () => {
  it("RSA-ключ в формате PKCS#8 переводится в PKCS#1; без пароля и ключа - понятная ошибка", async () => {
    const { cleanInput } = await import("@/core/deploy");
    const crypto = await import("node:crypto");
    const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pkcs8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const r = cleanInput({ host: "203.0.113.10", port: 22, user: "ubuntu", private_key: pkcs8 });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.input.privateKey).toContain("BEGIN RSA PRIVATE KEY");
    expect(r.input.password).toBeNull();
    const bad = cleanInput({ host: "203.0.113.10", port: 22, user: "ubuntu", private_key: "ssh-rsa AAAA public" });
    expect(bad.ok).toBe(false);
    const inner = cleanInput({ host: "10.0.0.244", port: 22, user: "ubuntu", private_key: pkcs8 });
    expect(!inner.ok && inner.errors[0].message).toMatch(/внутренний адрес/);
    const none = cleanInput({ host: "203.0.113.10", port: 22, user: "ubuntu" });
    expect(!none.ok && none.errors[0].message).toBe("Введите пароль от сервера или выберите файл ключа");
  });
});
