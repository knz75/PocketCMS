// Готовый к запуску архив для хостинга: распаковать, запустить `node server.js` (или `npm start`).
// Ничего собирать на хостинге не нужно - всё нужное уже внутри. Сначала: npm run build.
// Итог: release/cms-v{версия}-server.tar.gz
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const out = path.join(root, ".next", "standalone");
if (!fs.existsSync(path.join(out, "server.js"))) {
  console.error("Сначала соберите: npm run build");
  process.exit(1);
}
const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const stage = path.join(root, ".next", "pack", "cms");
fs.rmSync(path.dirname(stage), { recursive: true, force: true });
fs.cpSync(out, stage, { recursive: true });
for (const name of ["data", "release", ".env", ".env.local", ".env.production"]) fs.rmSync(path.join(stage, name), { recursive: true, force: true });
// Хостинг-панели выполняют npm install: зависимостей нет - всё уже в node_modules.
fs.writeFileSync(
  path.join(stage, "package.json"),
  JSON.stringify({ name: "cms", version, private: true, scripts: { start: "node server.js" }, engines: { node: ">=22" } }, null, 2) + "\n",
);
fs.copyFileSync(path.join(root, "docs", "install.md"), path.join(stage, "INSTALL.md"));
fs.mkdirSync(path.join(root, "release"), { recursive: true });
const file = path.join(root, "release", `cms-v${version}-server.tar.gz`);
// Относительные пути: tar из Git для Windows принимает «C:» за адрес удалённого сервера.
execFileSync("tar", ["-czf", path.relative(root, file).replaceAll("\\", "/"), "-C", path.relative(root, path.dirname(stage)).replaceAll("\\", "/"), "cms"], { cwd: root, stdio: "inherit" });
fs.rmSync(path.dirname(stage), { recursive: true, force: true });
console.log(`[pack-server] ${path.relative(root, file)} (${Math.round(fs.statSync(file).size / 1024 / 1024)} МБ)`);
