import { notFound, redirect } from "next/navigation";
import { currentStaff } from "@/core/auth";
import { getPreview } from "@/core/preview";
import { renderSite } from "@/app/(store)/site";
import { PageBody, type PageData } from "@/blocks/pages/ui/page";

export const dynamic = "force-dynamic";

/** Живой предпросмотр страницы из редактора: черновик в рамке сайта (только для вошедших в админку). */
export default async function PagePreview({ params }: { params: Promise<{ token: string }> }) {
  if (!(await currentStaff())) redirect("/login");
  const d = getPreview<PageData & { slug: string }>("page", (await params).token);
  if (!d) notFound();
  return renderSite(d.slug ? [d.slug] : [], {}, <PageBody page={d} editable />);
}
