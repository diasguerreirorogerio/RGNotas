import { routing } from "@/i18n/routing";

export type DashboardLocale = (typeof routing.locales)[number];

/**
 * Language of the dashboard, login and consent screens, which have no locale in the URL.
 * A NEXT_LOCALE cookie with a known locale wins; without one (or with an unknown value)
 * they open in the site's default locale, the same one the rest of the site uses.
 */
export function dashboardLocale(cookieValue: string | undefined): DashboardLocale {
  return (routing.locales as readonly string[]).includes(cookieValue ?? "")
    ? (cookieValue as DashboardLocale)
    : routing.defaultLocale;
}
