import { redirect } from "next/navigation";
import { currentAdmin } from "@/core/auth";
import { syncRegistry } from "@/core/registry";
import PaymentsManager from "./manager";

export const dynamic = "force-dynamic";

export default async function PaymentsPage() {
  if (!(await currentAdmin())) redirect("/admin");
  await syncRegistry(); // после обновления CMS описание блока «Оплата» в базе ещё старое (заглушка)
  return <PaymentsManager />;
}
