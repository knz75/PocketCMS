import { redirect } from "next/navigation";
import { currentAdmin } from "@/core/auth";
import SourcesManager from "./manager";

export const dynamic = "force-dynamic";

export default async function SourcesPage() {
  if (!(await currentAdmin())) redirect("/admin");
  return <SourcesManager />;
}
