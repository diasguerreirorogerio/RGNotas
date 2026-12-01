import { SITE_NAME, SITE_URL, pageUrl, type SeoLocale } from "@/lib/seo";

/** Public contact address, the same one the security page shows. */
export const CONTACT_EMAIL = "contato@rgconnect.tech";

const ORG_REF = { "@id": `${SITE_URL}/#organization` };

export interface Crumb {
  name: string;
  /** Absolute URL. */
  url: string;
}

/** schema.org BreadcrumbList from ordered crumbs (the first is the site home). */
export function breadcrumbList(crumbs: Crumb[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({ "@type": "ListItem", position: index + 1, name: crumb.name, item: crumb.url })),
  };
}

/** Home > Docs (> page), in the page's language. */
export function docsCrumbs(locale: SeoLocale, ...rest: Crumb[]): Crumb[] {
  return [
    { name: SITE_NAME, url: pageUrl(locale) },
    { name: locale === "pt" ? "Documentação" : "Docs", url: pageUrl(locale, "/docs") },
    ...rest,
  ];
}

