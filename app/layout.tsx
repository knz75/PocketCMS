import { getSettings, isInstalled } from "@/core/db/settings";
import type { Metadata } from "next";
import "./fonts.css";
import "./globals.css";
import "./admin.css";

export const metadata: Metadata = { title: "Модульная CMS" };

// Язык страницы - язык сайта (поисковики и озвучка экрана). Админка внутри помечена lang="ru" сама.
// Направление письма (rtl) ставит обёртка сайта, чтобы не перевернуть админку.
async function htmlLang(): Promise<string> {
  try {
    if (!(await isInstalled())) return "ru";
    return (await getSettings()).language ?? "ru";
  } catch {
    return "ru";
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={await htmlLang()}>
      <body>{children}</body>
    </html>
  );
}
