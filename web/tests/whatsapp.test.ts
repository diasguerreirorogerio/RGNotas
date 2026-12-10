import { describe, expect, it } from "vitest";
import { whatsappPhone, whatsappUrl } from "@/lib/whatsapp";

describe("WhatsApp links", () => {
  it("puts the country code on a Brazilian number typed with DDD", () => {
    expect(whatsappPhone("(62) 99999-0000")).toBe("5562999990000");
    expect(whatsappPhone("62 3333-4444")).toBe("556233334444");
    expect(whatsappPhone("+55 62 99999-0000")).toBe("5562999990000");
  });

  it("refuses what is not a phone and leaves empty as no number", () => {
    expect(whatsappPhone("")).toBeNull();
    expect(whatsappPhone("99999-0000")).toBeNull();
    expect(whatsappPhone("062999990000")).toBeNull();
    expect(whatsappPhone("01 99999-0000")).toBeNull();
  });

  it("encodes the message, with or without a number", () => {
    expect(whatsappUrl("5562999990000", "Olá! PDF: https://x.test/d/a/pdf")).toBe("https://wa.me/5562999990000?text=Ol%C3%A1!%20PDF%3A%20https%3A%2F%2Fx.test%2Fd%2Fa%2Fpdf");
    expect(whatsappUrl(null, "a b")).toBe("https://wa.me/?text=a%20b");
  });
});
