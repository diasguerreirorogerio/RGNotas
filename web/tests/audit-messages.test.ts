import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import { AUDIT_ACTIONS, auditItemText } from "@/lib/audit";
import en from "@/messages/en.json";
import pt from "@/messages/pt.json";

function apiActionCodes(): string[] {
  const source = readFileSync(join(__dirname, "../../api/src/modules/account-audit/domain/account-audit-action.ts"), "utf8");
  const list = source.slice(source.indexOf("["), source.indexOf("] as const"));
  return [...list.matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((match) => match[1]);
}

describe("audit action labels", () => {
  it("has a pt and en label for every action the API records", () => {
    const codes = apiActionCodes();
    expect(codes.length).toBeGreaterThan(0);
    expect([...AUDIT_ACTIONS].sort()).toEqual([...codes].sort());
    for (const messages of [pt, en]) {
      // Messages nest "invoice.issued" as actions.invoice.issued.
      const labels = Object.entries(messages.Audit.actions as Record<string, Record<string, string>>).flatMap(([group, items]) =>
        Object.entries(items).map(([name, label]) => [`${group}.${name}`, label] as const));
      const byCode = Object.fromEntries(labels);
      for (const code of codes) expect(byCode[code], code).toBeTruthy();
      expect(Object.keys(byCode).sort()).toEqual([...codes].sort());
    }
  });
});

describe("auditItemText for the new actions", () => {
  const t = createTranslator({ locale: "pt", messages: pt, namespace: "Audit" }) as unknown as Parameters<typeof auditItemText>[1];
  const base = { id: "e", occurredAt: "2026-12-16T10:00:00Z", environment: "test" as const, actor: { type: "user" as const, label: "Ana", onBehalfOf: null } };

  it("shows the voided range and the import counts", () => {
    expect(auditItemText({ ...base, action: "invoice.numbers_voided", target: { type: "company", id: "c", label: null }, metadata: { model: 55, series: 1, start: 10, end: 12 } }, t)).toBe("Série 1: nº 10 a 12");
    expect(auditItemText({ ...base, action: "product.imported", target: { type: "company", id: "c", label: null }, metadata: { source: "spreadsheet", created: 4, updated: 2 } }, t)).toBe("4 novos, 2 atualizados");
    expect(auditItemText({ ...base, action: "invoice.cancelled", target: { type: "invoice", id: "d", label: "NFC-e nº 7 série 2" }, metadata: { type: "nfce" } }, t)).toBe("NFC-e nº 7 série 2");
  });
});
