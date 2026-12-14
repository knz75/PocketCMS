import { redirect } from "next/navigation";
import { currentAdmin } from "@/core/auth";

export const dynamic = "force-dynamic";

/** Настройки ИИ - только владелец. */
export default async function AiLayout({ children }: { children: React.ReactNode }) {
  if (!(await currentAdmin())) redirect("/admin");
  return children;
}
