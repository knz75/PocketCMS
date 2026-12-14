import { renderSite, siteMetadata } from "./site";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export const generateMetadata = () => siteMetadata([]);

/** Главная страница сайта. Остальные адреса - [...path]/page.tsx; обе рисует site.tsx. */
export default async function Home({ searchParams }: Props) {
  return renderSite([], await searchParams);
}
