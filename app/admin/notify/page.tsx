import { redirect } from "next/navigation";
import { currentAdmin } from "@/core/auth";
import NotifyManager from "./manager";

export const dynamic = "force-dynamic";

export default async function NotifyPage() {
  if (!(await currentAdmin())) redirect("/admin");
  return <NotifyManager />;
}
