// WHAT A SEARCH ENGINE OR A SHARED LINK READS ABOUT A PAGE: one title, one
// description, one canonical address, and the same three as og: tags. No
// image yet. The operator console does not use this: it is noindex and
// stays out of robots.txt and the sitemap, which would only advertise it.
import Head from "next/head";
import { useRouter } from "next/router";

/** The public address. public/robots.txt and public/sitemap.xml repeat it;
 *  e2e/seo.spec.ts holds the three together. */
export const SITE_ORIGIN = "https://namson.dev";

/** This page's own address without its query, or undefined while a dynamic
 *  page is still the `[key]` template it was prerendered as. */
export function useCanonicalPath(): string | undefined {
  const { isReady, asPath } = useRouter();
  const path = asPath.split(/[?#]/)[0];
  return isReady && !path.includes("[") ? path : undefined;
}

export default function Seo({ title, description, path }: {
  title: string;
  description: string;
  /** "/trivela/ratings". Left out: no canonical and no og:url. */
  path?: string;
}) {
  const url = path && `${SITE_ORIGIN}${path}`;
  return (
    <Head>
      <title>{title}</title>
      <meta name="description" content={description} key="description" />
      <meta property="og:title" content={title} key="og:title" />
      <meta property="og:description" content={description} key="og:description" />
      <meta property="og:type" content="website" key="og:type" />
      {url && <link rel="canonical" href={url} key="canonical" />}
      {url && <meta property="og:url" content={url} key="og:url" />}
    </Head>
  );
}
