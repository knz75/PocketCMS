// Собирает карту модулей блоков из папок /blocks/<id>/ (где есть manifest.json).
// Запускается перед dev/build. Ядро эту карту не импортирует - её передаёт приложение.
//   blocks/_generated/server.ts - server/index.ts и серверные ui-компоненты (слоты витрины)
//   blocks/_generated/client.ts - ui-компоненты с "use client" (окна админки)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const blocksDir = path.join(root, "blocks");
const outDir = path.join(blocksDir, "_generated");

const server = [];
const client = [];

for (const d of fs.readdirSync(blocksDir, { withFileTypes: true })) {
  if (!d.isDirectory() || d.name.startsWith("_")) continue;
  const dir = path.join(blocksDir, d.name);
  if (!fs.existsSync(path.join(dir, "manifest.json"))) continue;
  const id = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).id;

  const srv = { id, server: null, ui: [] };
  const cli = { id, ui: [] };
  for (const f of ["index.ts", "index.tsx"]) {
    if (fs.existsSync(path.join(dir, "server", f))) srv.server = `../${d.name}/server`;
  }
  const uiDir = path.join(dir, "ui");
  if (fs.existsSync(uiDir)) {
    for (const f of fs.readdirSync(uiDir)) {
      if (!/\.tsx?$/.test(f)) continue;
      const name = f.replace(/\.tsx?$/, "");
      const src = fs.readFileSync(path.join(uiDir, f), "utf8");
      const isClient = /^\s*["']use client["']/.test(src);
      (isClient ? cli : srv).ui.push([name, `../${d.name}/ui/${name}`]);
    }
  }
  server.push(srv);
  client.push(cli);
}

const q = JSON.stringify;
const srvTs = `// АВТОГЕНЕРАЦИЯ scripts/gen-blocks.mjs - не править руками
import "server-only";
import type { ServerModuleMap } from "@/core/registry/types";

export const serverModules: ServerModuleMap = {
${server
  .map(
    (b) => `  ${q(b.id)}: {
    server: ${b.server ? `() => import(${q(b.server)})` : "undefined"},
    ui: {${b.ui.map(([n, p]) => `\n      ${q(n)}: () => import(${q(p)}),`).join("")}
    },
  },`
  )
  .join("\n")}
};
`;
const cliTs = `// АВТОГЕНЕРАЦИЯ scripts/gen-blocks.mjs - не править руками
"use client";
import { lazy, type ComponentType, type LazyExoticComponent } from "react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const clientModules: Record<string, Record<string, LazyExoticComponent<ComponentType<any>>>> = {
${client
  .map((b) => `  ${q(b.id)}: {${b.ui.map(([n, p]) => `\n    ${q(n)}: lazy(() => import(${q(p)})),`).join("")}\n  },`)
  .join("\n")}
};
`;

fs.mkdirSync(outDir, { recursive: true });
// Пишем, только если содержимое изменилось: иначе запущенный `npm run dev` видит «изменение»,
// пересобирается и перезагружает открытые вкладки (например, при каждом `npm test`).
const writeIfChanged = (file, text) => {
  const f = path.join(outDir, file);
  if (!fs.existsSync(f) || fs.readFileSync(f, "utf8") !== text) fs.writeFileSync(f, text);
};
writeIfChanged("server.ts", srvTs);
writeIfChanged("client.ts", cliTs);
console.log(`[gen-blocks] блоков: ${server.length} (${server.map((b) => b.id).join(", ")})`);
