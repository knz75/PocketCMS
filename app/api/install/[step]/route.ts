import { isLanguage } from "@/core/site/i18n";
import { localizeStarter } from "@/core/site/starter";
import { isCurrency } from "@/core/site/money";
import { sql } from "@/core/db/pg";
import postgres from "postgres";
import { PG_OPTIONS } from "@/core/db/pg";
import { databaseFromEnv, isEmbedded, readConfig, secretsKey, writeConfig } from "@/core/db/config";
import { startEmbedded } from "@/core/db/embedded";
import { migrate } from "@/core/migrations/runner";
import { isInstalled, setSetting } from "@/core/db/settings";
import { countUsers, createUser, signIn } from "@/core/auth";
import { installBlocks, listBlocks, scanManifests } from "@/core/registry";
import type { BlockRow } from "@/core/registry/types";
import { serverModules } from "@/blocks/_generated/server";
import { llmOp } from "@/core/llm/ops";
import { checkEnvironment } from "@/core/system/env-check";
import { BackupError, MAX_BACKUP, restoreBackup } from "@/core/backup";
import { fail, json, notFound, readJson } from "../../_lib";
import { BodyTooLarge, readForm } from "@/core/http/body";
import { clientIp } from "@/core/http/limit";
import { httpsRequest } from "@/core/auth";
import { INSTALL_COOKIE, logInstallCode, sameCode, tooManyTries } from "@/core/system/install-code";
import { cookies } from "next/headers";
import { installGate } from "../gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Строка подключения из полей формы (как в WordPress: сервер, база, пользователь, пароль). */
function buildUrl(b: Record<string, unknown>): string | null {
  const url = String(b.url ?? "").trim();
  if (url) return /^postgres(ql)?:\/\//.test(url) ? url : null;
  const host = String(b.host ?? "").trim() || "localhost";
  const port = Number(b.port) || 5432;
  const db = String(b.database ?? "").trim();
  const user = String(b.user ?? "").trim();
  if (!db || !user || !/^[\w.-]+$/.test(host)) return null;
  const local = host === "localhost" || host === "127.0.0.1";
  const ssl = b.ssl === undefined ? !local : !!b.ssl;
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(String(b.password ?? ""))}@${host}:${port}/${encodeURIComponent(db)}${ssl ? "?sslmode=require" : ""}`;
}

/** Понятное объяснение частых ошибок подключения. */
function dbError(e: unknown): string {
  // Node при недоступном сервере отдаёт AggregateError: пустое message, код - в code или во вложенных ошибках.
  const err = e as { code?: string; message?: string; errors?: { code?: string; message?: string }[] };
  const m = [err.message, err.code, ...(err.errors ?? []).map((x) => `${x.code ?? ""} ${x.message ?? ""}`)].filter(Boolean).join(" ");
  if (err.code === "28P01" || /password authentication/i.test(m)) return "Неверный пользователь или пароль базы.";
  if (err.code === "3D000" || /does not exist/i.test(m)) return "Такой базы ещё нет.";
  if (/ECONNREFUSED/.test(m)) return "По этому адресу и порту PostgreSQL не отвечает. Если вы на своём компьютере - похоже, PostgreSQL не установлена или не запущена. Проще выбрать «Встроенная база».";
  if (/ENOTFOUND|EAI_AGAIN/.test(m)) return "Сервер базы с таким адресом не найден.";
  if (/ssl|tls/i.test(m)) return "Сервер требует другой режим SSL: поставьте или снимите галочку SSL.";
  if (/timeout/i.test(m)) return "Сервер базы не ответил вовремя.";
  return m || "Не удалось подключиться к базе.";
}

export async function GET(_req: Request, ctx: { params: Promise<{ step: string }> }) {
  if (await isInstalled().catch(() => false)) return notFound();
  const gate = await installGate();
  if (gate) return gate;
  const { step } = await ctx.params;

  if (step === "env") return json({ items: checkEnvironment() });

  if (step === "db") {
    // Пароль не возвращаем: только подключена ли база и откуда настройки.
    const c = readConfig();
    return json({ configured: !!(c.database_url || c.embedded), embedded: isEmbedded(), from_env: databaseFromEnv() });
  }

  if (step === "state") {
    // С какого шага продолжить. Шаги: 0 база, 1 админ, 2 сайт, 3 блоки, 4 оформление, 5 ИИ, 6 готово.
    // Оформление пропускается без темы, ИИ - если ни один выбранный блок не умеет работать с ИИ.
    try {
      const [s] = await sql()`select
        (select count(*) from users where role = 'admin')::int as admins,
        (select count(*) from settings where key = 'project_name')::int as site,
        (select count(*) from settings where key = 'llm')::int as llm,
        (select count(*) from blocks)::int as blocks`;
      if (!s.admins) return json({ resume: 1 });
      if (!s.site) return json({ resume: 2 });
      if (!s.blocks) return json({ resume: 3 });
      const active = (await listBlocks()).filter((b) => b.status === "active");
      const theme = active.find((b) => b.manifest.theme);
      if (theme && !theme.config.theme) return json({ resume: 4 });
      // ИИ предлагаем всегда: на нём держатся оформление словами, свои разделы по описанию, заполнение записей.
      if (!s.llm) return json({ resume: 5 });
      return json({ resume: 6 });
    } catch {
      return json({ resume: 0 });
    }
  }

  if (step === "blocks") {
    const m = await scanManifests();
    return json(m.map((x) => ({ id: x.id, title: x.title, description: x.description ?? "", stub: !!x.stub, requires: x.requires ?? [] })));
  }

  if (step === "themes") {
    const t = await themeServer();
    if (!t) return json([]);
    return json(await t.actions!.themes({}));
  }

  return notFound();
}

export async function POST(req: Request, ctx: { params: Promise<{ step: string }> }) {
  if (await isInstalled().catch(() => false)) return notFound();
  const { step } = await ctx.params;
  if (step === "code") return codeStep(req);
  const gate = await installGate();
  if (gate) return gate;
  if (step === "restore") return restoreStep(req);
  const body = await readJson(req);

  if (step === "db") return dbStep(body);

  // Шаги 2-6 требуют созданных таблиц.
  try {
    await sql()`select 1 from settings limit 1`;
  } catch {
    return fail("Сначала подключите базу данных (шаг 1)", 409);
  }

  if (step === "admin") {
    const email = String(body.email ?? "").trim();
    const password = String(body.password ?? "");
    if (!/^\S+@\S+\.\S+$/.test(email)) return fail("Некорректный email");
    if (password.length < 8) return fail("Пароль - минимум 8 символов");
    if ((await countUsers("admin")) > 0) return fail("Администратор уже создан", 409);

    await createUser(email, password, "admin");
    await signIn(email, password); // cookie сессии: после установки админка откроется без входа
    return json({ ok: true });
  }

  if (step === "settings") {
    const project_name = String(body.project_name ?? "").trim();
    const language = String(body.language ?? "").trim();
    if (!project_name || project_name.length > 100) return fail("Название сайта: 1-100 символов");
    if (!isLanguage(language)) return fail("Укажите язык");
    const currency = String(body.currency ?? "USD").toUpperCase();
    if (!isCurrency(currency)) return fail("Выберите валюту");
    await setSetting("project_name", project_name);
    await setSetting("language", language);
    await setSetting("currency", currency);
    await localizeStarter(language, project_name); // стартовые Главная и Контакты - на языке сайта
    return json({ ok: true });
  }

  // Шаг "ИИ": та же логика, что в админке (get / models / test / save).
  if (step.startsWith("ai-")) {
    const r = await llmOp(step.slice(3), body);
    return json(r.data, r.status);
  }

  if (step === "blocks") {
    const selected: string[] = Array.isArray(body.selected) ? body.selected.map(String) : [];
    // Зависимости (manifest.requires) подключаются вместе с блоком.
    const manifests = await scanManifests();
    const add = (id: string) => {
      if (selected.includes(id)) return;
      selected.push(id);
      for (const r of manifests.find((m) => m.id === id)?.requires ?? []) add(r);
    };
    for (const id of [...selected]) for (const r of manifests.find((m) => m.id === id)?.requires ?? []) add(r);
    await installBlocks(selected);
    return json({ ok: true });
  }

  if (step === "theme") {
    const t = await themeServer();
    if (!t) return fail("Тема не подключена", 409);
    try {
      await t.actions!.save(body);
    } catch (e) {
      return fail((e as Error).message);
    }
    return json({ ok: true });
  }

  if (step === "finish") {
    if (!(await countUsers("admin"))) return fail("Сначала создайте администратора (шаг 2)", 409);
    const [b] = await sql()`select count(*)::int as n from blocks`;
    if (!b.n) return fail("Сначала выберите, какой сайт делаем (шаг 4)", 409);
    await setSetting("install_done", true);
    await startBackground();
    return json({ ok: true, redirect: "/admin" });
  }

  return notFound();
}

/** Код установки из лога сервера: верный - cookie на 12 часов, дальше установщик открыт этому браузеру. */
async function codeStep(req: Request) {
  const ip = clientIp(req);
  if (tooManyTries(ip)) return fail("Слишком много попыток. Подождите 15 минут", 429);
  const { code } = await readJson(req);
  if (!sameCode(String(code ?? ""))) {
    tooManyTries(ip, true);
    logInstallCode(); // напомнить код в логе - вдруг первая строка уже уехала
    return fail("Неверный код");
  }
  (await cookies()).set(INSTALL_COOKIE, String(code).trim(), {
    httpOnly: true,
    sameSite: "strict",
    secure: await httpsRequest(),
    path: "/",
    maxAge: 12 * 3600,
  });
  return json({ ok: true });
}

/**
 * Перенос готового сайта: копия, сделанная в админке на компьютере (Данные и копии -> Скачать копию),
 * восстанавливается в новую пустую базу. Только до создания администратора - чужой сайт так не перезаписать.
 */
async function restoreStep(req: Request) {
  try {
    await sql()`select 1 from settings limit 1`;
  } catch {
    return fail("Сначала подключите базу данных (шаг 1)", 409);
  }
  if ((await countUsers("admin")) > 0) return fail("Администратор уже создан - копию можно восстановить в админке", 409);
  if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return fail("Выберите файл копии");
  const form = await readForm(req, MAX_BACKUP + 64 * 1024).catch((e) => (e instanceof BodyTooLarge ? "big" : null));
  if (form === "big") return fail("Файл слишком большой", 413);
  const f = form?.get("file");
  if (!form || !(f instanceof File)) return fail("Выберите файл копии");
  try {
    const r = await restoreBackup(Buffer.from(await f.arrayBuffer()), String(form.get("password") ?? "") || null);
    if (!(await countUsers("admin"))) return fail("В копии нет администратора - это копия незавершённой установки", 422);
    await setSetting("install_done", true);
    await startBackground();
    return json({ ok: true, ...r, redirect: "/login" });
  } catch (e) {
    if (e instanceof BackupError) return fail(e.message, 422);
    console.error("[install restore]", e);
    return fail("Не получилось восстановить - подробности в журнале сервера", 500);
  }
}

/** Пока не создан администратор, базу можно поменять (ошиблись - выбрали другую). */
async function dbLocked(): Promise<boolean> {
  const c = readConfig();
  if (!c.database_url && !c.embedded) return false;
  try {
    if (c.embedded) await startEmbedded();
    return (await countUsers("admin")) > 0;
  } catch {
    return false; // старая база недоступна - значит, и админа в ней не достать
  }
}

async function finishDb(patch: { database_url?: string; embedded: boolean }) {
  if (!databaseFromEnv()) writeConfig(patch);
  secretsKey(); // создать ключ шифрования, если его ещё нет
  const res = await migrate();
  if (!res.ok) return json({ ok: false, error: res.error ?? "Не удалось создать таблицы", progress: res.progress }, 500);
  return json({ ok: true, progress: res.progress });
}

/**
 * Шаг 1. Три пути:
 *  mode=embedded - встроенная база в data/pgdata, ничего не нужно (попробовать на своём компьютере);
 *  поля или строка - своя PostgreSQL; create=true - сначала создать в ней базу;
 *  DATABASE_URL в окружении - просто создать таблицы.
 */
async function dbStep(body: Record<string, unknown>) {
  if (databaseFromEnv()) return finishDb({ embedded: false });

  if (body.mode === "embedded") {
    if (!isEmbedded() && (await dbLocked())) return fail("Администратор уже создан в текущей базе - базу сменить нельзя", 409);
    try {
      await startEmbedded();
    } catch (e) {
      return fail("Не удалось запустить встроенную базу: " + (e as Error).message, 500);
    }
    return finishDb({ embedded: true, database_url: undefined });
  }

  const url = buildUrl(body);
  if (!url) return fail("Заполните имя базы и пользователя (или вставьте строку подключения postgresql://…)");
  if (readConfig().database_url !== url && (await dbLocked())) return fail("Администратор уже создан в текущей базе - базу сменить нельзя", 409);

  if (body.create === true) {
    const u = new URL(url);
    const name = decodeURIComponent(u.pathname.slice(1));
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(name)) return fail("Имя базы: латинские буквы, цифры и _, начинается с буквы");
    u.pathname = "/postgres"; // служебная база, она есть всегда
    const admin = postgres(u.toString(), { ...PG_OPTIONS, max: 1, connect_timeout: 10 });
    try {
      await admin.unsafe(`create database "${name}"`);
    } catch (e) {
      if ((e as { code?: string }).code !== "42P04") {
        const msg = (e as { code?: string }).code === "42501" ? "У этого пользователя нет права создавать базы." : dbError(e);
        return fail(msg);
      }
    } finally {
      await admin.end({ timeout: 1 });
    }
  }

  const probe = postgres(url, { ...PG_OPTIONS, max: 1, connect_timeout: 10 });
  try {
    const [r] = await probe`select current_setting('server_version_num')::int as v`;
    if (r.v < 130000) return fail("Нужен PostgreSQL 13 или новее");
  } catch (e) {
    const missing = (e as { code?: string }).code === "3D000";
    return json({ error: dbError(e), can_create: missing }, 400);
  } finally {
    await probe.end({ timeout: 1 });
  }
  return finishDb({ database_url: url, embedded: false });
}

/** Серверная часть активной темы (manifest.theme): у темы есть действия themes / get / save. */
async function themeServer() {
  const theme = (await listBlocks()).find((b: BlockRow) => b.status === "active" && b.manifest.theme);
  const loader = theme && serverModules[theme.id]?.server;
  if (!loader) return null;
  const srv = (await loader()).default;
  return srv.actions?.themes && srv.actions?.save ? srv : null;
}

/** Сайт только что установлен: фоновая работа (правила, почта, задания) стартует сейчас, а не после перезапуска. */
async function startBackground() {
  (await import("@/core/scheduler/tasks")).registerCoreTasks();
  (await import("@/core/scheduler")).startScheduler();
}
