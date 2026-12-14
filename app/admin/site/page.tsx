import { redirect } from "next/navigation";
import { currentAdmin } from "@/core/auth";
import SiteSettings from "./manager";

export const dynamic = "force-dynamic";

export default async function SiteSettingsPage() {
  if (!(await currentAdmin())) redirect("/admin");
  return <SiteSettings />;
}
