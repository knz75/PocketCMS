import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": root,
      // "server-only" падает вне сервера Next; в тестах это пустой модуль.
      "server-only": path.resolve(root, "tests/stubs/empty.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Тесты с базой поднимают свою PGlite в памяти - по одному файлу за раз.
    fileParallelism: false,
    testTimeout: 30000,
    // Фоновая отправка уведомлений в тестах выключена: тесты зовут collect/deliver сами.
    env: { NOTIFY_AUTO: "0", BACKUP_AUTO: "0", SCHEDULER_AUTO: "0" },
    hookTimeout: 60000,
  },
});
