// Собирает app/fonts.css из пакетов @fontsource-variable: только латиница и кириллица,
// чтобы в сборку не попадали греческие и вьетнамские файлы. Шрифты лежат у нас, внешних сервисов нет.
// Запуск после добавления шрифта: node scripts/gen-fonts.mjs
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(root, "node_modules", "@fontsource-variable");
const KEEP = /-(latin|latin-ext|cyrillic|cyrillic-ext)-wght-normal \*\//;

let out = "/* Сгенерировано scripts/gen-fonts.mjs - руками не править */\n";
for (const pkg of readdirSync(dir).sort()) {
  const css = readFileSync(path.join(dir, pkg, "wght.css"), "utf8");
  for (const chunk of css.split(/(?=\/\* )/)) {
    if (!KEEP.test(chunk)) continue;
    out += chunk.replace(/url\(\.\/files\//g, `url(../node_modules/@fontsource-variable/${pkg}/files/`).trim() + "\n";
  }
}
writeFileSync(path.join(root, "app", "fonts.css"), out);
console.log("app/fonts.css готов");
