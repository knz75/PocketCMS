import type { Metadata } from "next";
import { __ } from "@/core/i18n/admin";
import AdminLangProvider from "@/core/i18n/provider";
import { serverAdminLang } from "@/core/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  await serverAdminLang();
  return { title: __("Вход") };
}

/** Вход в админку - на языке админки (RU/EN). */
export default async function LoginLayout({ children }: { children: React.ReactNode }) {
  return <AdminLangProvider lang={await serverAdminLang()}>{children}</AdminLangProvider>;
}
