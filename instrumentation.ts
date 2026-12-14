// Вызывается один раз при старте сервера Next.js.
// Если система уже установлена, а в новой версии CMS появились SQL-файлы
// в /core/migrations, они применяются до приёма запросов (как обновление БД в WordPress).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { readConfig, isEmbedded } = await import("./core/db/config");
  if (isEmbedded()) await (await import("./core/db/embedded")).startEmbedded();
  if (!process.env.DATABASE_URL?.trim() && !readConfig().database_url && !isEmbedded()) return;
  const { isInstalled } = await import("./core/db/settings");
  if (!(await isInstalled())) return; // до установки миграции запускает /install
  const { migrate, pendingMigrations } = await import("./core/migrations/runner");
  const pending = await pendingMigrations();
  if (pending.length) {
    const res = await migrate();
    if (res.ok) console.log(`[migrations] применены: ${pending.join(", ")}`);
    else return console.error(`[migrations] ошибка, база не изменена: ${res.error}`);
  }
  // Картинки, загруженные до v1.13 только на диск, - в базу (на хостингах без постоянного диска).
  await (await import("./core/media")).syncUploadsToDb().catch((e) => console.error("[media]", e));
  // Уведомления: повторы после сбоев идут и без запросов к сайту.
  (await import("./core/notify/rules")).startNotifyTimer();
  // Входящая почта: проверка раз в 2 минуты.
  (await import("./core/automation")).startSourcesTimer();
  // Файлы, загруженные в форму сайта, но не отправленные (брошенная заявка), - удаляются через сутки.
  const { cleanupOrphans } = await import("./core/files");
  const clean = () => cleanupOrphans().catch((e) => console.error("[files]", e));
  void clean();
  (setInterval(clean, 6 * 3600_000) as { unref?: () => void }).unref?.();
  // Автокопия данных раз в сутки (data/backups, хранятся последние 7).
  (await import("./core/backup")).startBackupTimer();
}
