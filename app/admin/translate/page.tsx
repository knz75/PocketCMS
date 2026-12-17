import { redirect } from "next/navigation";
import { currentStaff } from "@/core/auth";
import { getSettings } from "@/core/db/settings";
import { languagesOf } from "@/core/site/lang";
import Translations from "./manager";

export const dynamic = "force-dynamic";

/** Переводы сайта на другие языки (как Translate & Adapt в Shopify или управление переводами в WPML). */
export default async function TranslatePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await currentStaff();
  if (!u || u.role === "viewer") redirect("/admin");
  const s = await getSettings();
  const { main, extra } = languagesOf(s);
  const q = await searchParams;
  return <Translations main={main} langs={extra} owner={u.role === "admin"} open={q.kind && q.ref ? { kind: q.kind, ref: q.ref, lang: q.lang } : null} />;
}
