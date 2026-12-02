import { describe, expect, it } from "vitest";
import { routing } from "@/i18n/routing";
import { dashboardLocale } from "@/lib/dashboard-locale";

describe("dashboard locale (no locale in the URL)", () => {
  it("opens in the site default (pt) without a NEXT_LOCALE cookie", () => {
    expect(routing.defaultLocale).toBe("pt");
    expect(dashboardLocale(undefined)).toBe("pt");
  });

  it("falls back to the default for an unknown cookie value", () => {
    expect(dashboardLocale("fr")).toBe("pt");
    expect(dashboardLocale("")).toBe("pt");
  });

  it("keeps English for someone who chose en", () => {
    expect(dashboardLocale("en")).toBe("en");
  });

  it("keeps Portuguese for someone who chose pt", () => {
    expect(dashboardLocale("pt")).toBe("pt");
  });
});
