import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import pt from "@/messages/pt.json";
import en from "@/messages/en.json";

vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async ({ locale, namespace }: { locale: string; namespace: "FreeTrial" }) => {
    const messages = (locale === "pt" ? pt : en)[namespace] as Record<string, string>;
    return (key: string, values?: { count?: number }) => messages[key].replace(/\{count, plural,.*?other \{(.*?)\}\}/, (_m, other: string) => other.replace("#", String(values?.count)));
  },
}));

vi.mock("@/lib/plans-catalog-server", () => ({ fetchWelcomeNotes: async () => welcomeNotes.value }));
const welcomeNotes = vi.hoisted(() => ({ value: 5 }));

import StartPage, { generateMetadata } from "@/app/[locale]/start/page";
import { proxy } from "@/proxy";

const params = (locale: string) => ({ params: Promise.resolve({ locale }) });

describe("start page", () => {
  it("renders the steps, the curl snippet, the unchanged free-plan copy and the signup CTA", async () => {
    const html = renderToStaticMarkup(await StartPage(params("pt")));
    expect(html).toContain("Comece grátis");
    expect(html).toContain("rgnotas_test_");
    expect(html).toContain("/v1/invoices");
    expect(html).toContain("5 primeiras notas grátis.");
    expect(html).toContain("5 notas grátis por pessoa.");
    expect(html).toContain('href="/login?mode=signup"');
    expect(html).not.toContain("FAQPage");
  });

  it("hides the free-notes box when the admin chose none", async () => {
    welcomeNotes.value = 0;
    const html = renderToStaticMarkup(await StartPage(params("pt")));
    welcomeNotes.value = 5;
    expect(html).not.toContain('id="free-plan"');
  });

  it("is indexable with canonical and hreflang", async () => {
    const meta = await generateMetadata(params("en"));
    expect(meta.robots).toBeUndefined();
    expect(meta.alternates?.canonical).toBe("https://rgnotas.rgconnect.tech/en/start");
    expect(meta.alternates?.languages).toMatchObject({ pt: "https://rgnotas.rgconnect.tech/pt/start" });
  });

  it("redirects /signup permanently to the start page", () => {
    const root = proxy(new NextRequest("https://rgnotas.rgconnect.tech/signup", { headers: { cookie: "NEXT_LOCALE=pt" } }));
    expect(root.status).toBe(308);
    expect(new URL(root.headers.get("location")!).pathname).toBe("/pt/start");
    const en = proxy(new NextRequest("https://rgnotas.rgconnect.tech/en/signup"));
    expect(new URL(en.headers.get("location")!).pathname).toBe("/en/start");
  });
});
