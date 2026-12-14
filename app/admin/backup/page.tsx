import { redirect } from "next/navigation";
import { currentAdmin } from "@/core/auth";
import BackupManager from "./manager";

export const dynamic = "force-dynamic";

export default async function BackupPage() {
  if (!(await currentAdmin())) redirect("/admin");
  return <BackupManager />;
}
