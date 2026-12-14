import { renderSite, siteMetadata } from "../site";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ path: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props) {
  return siteMetadata((await params).path);
}

export default async function SitePage({ params, searchParams }: Props) {
  return renderSite((await params).path, await searchParams);
}
