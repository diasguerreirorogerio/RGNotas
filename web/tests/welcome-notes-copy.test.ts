import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import pt from "@/messages/pt.json";
import en from "@/messages/en.json";
import { buildLlmsTxt } from "@/lib/llms";

/** The free notes at sign-up are chosen in Admin → Cobrança; the copy follows the number, 0 included. */
describe("welcome notes copy follows the admin's number", () => {
  const login = (messages: typeof pt, count: number) => createTranslator({ locale: "pt", messages, namespace: "Login" })("freeCreditsTag", { count });

  it("shows the chosen number on the login tag", () => {
    expect(login(pt, 5)).toBe("5 NOTAS GRÁTIS");
    expect(login(en as typeof pt, 5)).toBe("5 INVOICES FREE");
  });

  it("promises no free note when the admin chose none", () => {
    expect(login(pt, 0)).toBe("TESTES GRÁTIS");
    const footer = createTranslator({ locale: "pt", messages: pt, namespace: "Login" })("footerNote", { count: 0 });
    expect(footer).not.toMatch(/\d/);
  });

  it("states no fixed number in the Terms of Use", () => {
    expect(JSON.stringify(pt)).not.toContain("Cada conta recebe 5 notas grátis");
    expect(JSON.stringify(en)).not.toContain("Every account gets 5 free invoices");
  });

  it("promises no fixed free notes in llms.txt", () => {
    expect(buildLlmsTxt("en")).not.toContain("first 5 invoices are free");
    expect(buildLlmsTxt("pt")).not.toContain("5 primeiras notas são grátis");
  });
});
