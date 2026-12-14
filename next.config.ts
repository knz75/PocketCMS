import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Самодостаточная сборка: .next/standalone запускается `node server.js` на любом сервере с Node.
  output: "standalone",
  serverExternalPackages: ["postgres", "@electric-sql/pglite", "@electric-sql/pglite-socket", "ssh2"],
  // Папка data/ (база, ключ шифрования, копии) никогда не попадает в сборку.
  outputFileTracingExcludes: { "/**": ["./data/**", "./release/**"] },
  // Файлы, которые сервер читает с диска во время работы.
  outputFileTracingIncludes: { "/**": ["./blocks/**/*.json", "./blocks/**/*.md", "./core/migrations/*.sql", "./node_modules/@electric-sql/pglite/dist/**"] },
};

export default nextConfig;
