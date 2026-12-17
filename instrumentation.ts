// Вызывается один раз при старте сервера Next.js.
// Если система уже установлена, а в новой версии CMS появились SQL-файлы
// в /core/migrations, они применяются до приёма запросов (как обновление БД в WordPress).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logInstallCode } = await import("./core/system/install-code");
  const { readConfig, isEmbedded } = await import("./core/db/config");
  if (isEmbedded()) await (await import("./core/db/embedded")).startEmbedded();
  if (!process.env.DATABASE_URL?.trim() && !readConfig().database_url && !isEmbedded()) return logInstallCode();
  const { isInstalled } = await import("./core/db/settings");
  if (!(await isInstalled())) return logInstallCode(); // до установки миграции запускает /install
  const { migrate, pendingMigrations } = await import("./core/migrations/runner");
  const pending = await pendingMigrations();
  if (pending.length) {
    const res = await migrate();
    if (res.ok) console.log(`[migrations] применены: ${pending.join(", ")}`);
    else return console.error(`[migrations] ошибка, база не изменена: ${res.error}`);
  }
  // Картинки, загруженные до v1.13 только на диск, - в базу (на хостингах без постоянного диска).
  await (await import("./core/media")).syncUploadsToDb().catch((e) => console.error("[media]", e));
  // Планировщик ядра: правила и повторы, напоминания, почта, автокопия, очистка, задания по времени.
  (await import("./core/scheduler/tasks")).registerCoreTasks();
  (await import("./core/scheduler")).startScheduler();
}
