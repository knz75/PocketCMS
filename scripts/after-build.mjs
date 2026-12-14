// После `next build`: готовим .next/standalone к запуску и переносу.
// 1) Сборщик может захватить папку data/ (база, ключ шифрования, копии) - её в сборке быть не должно.
// 2) Статические файлы (.next/static, public) нужно положить рядом с server.js.
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const out = path.join(root, ".next", "standalone");
if (fs.existsSync(out)) {
  for (const name of ["data", "release", ".env", ".env.local", ".env.production"]) fs.rmSync(path.join(out, name), { recursive: true, force: true });
  fs.cpSync(path.join(root, ".next", "static"), path.join(out, ".next", "static"), { recursive: true });
  if (fs.existsSync(path.join(root, "public"))) fs.cpSync(path.join(root, "public"), path.join(out, "public"), { recursive: true });
  console.log("[after-build] сборка готова: .next/standalone (без data/)");
}
