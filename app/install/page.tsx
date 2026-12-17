import type { Metadata } from "next";
import { __ } from "@/core/i18n/admin";
import { redirect } from "next/navigation";
import { isInstalled } from "@/core/db/settings";
import Wizard from "./wizard";
import AdminLangProvider from "@/core/i18n/provider";
import { serverAdminLang } from "@/core/i18n/server";
import { cookies } from "next/headers";
import { INSTALL_COOKIE, installCodeRequired, sameCode } from "@/core/system/install-code";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  await serverAdminLang();
  return { title: __("Установка CMS") };
}

export default async function InstallPage() {
  if (await isInstalled().catch(() => false)) redirect("/admin");
  return (
    <AdminLangProvider lang={await serverAdminLang()}>
      <Wizard needCode={installCodeRequired() && !sameCode((await cookies()).get(INSTALL_COOKIE)?.value)} />
    </AdminLangProvider>
  );
}
