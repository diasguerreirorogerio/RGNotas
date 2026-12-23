import { describe, expect, it } from "vitest";
import { buildPending } from "@/lib/fiscal-pending";
import type { NfeDocument } from "@/lib/nfe";
import type { Invoice } from "@/lib/types";

const note = (patch: Partial<NfeDocument>) => ({ id: "n", type: "nfce", companyId: "c1", series: 1, number: 10, status: "authorized", cancelRequestedAt: null, contingencyAt: null, contingencyDeadlineAt: null, createdAt: "2026-12-20T10:00:00Z", updatedAt: "2026-12-20T10:00:00Z", ...patch }) as NfeDocument;
const invoice = (patch: Partial<Invoice>) => ({ id: "i1", companyId: "c1", status: "authorized", customerName: "Ana", serviceDescription: "Consulta", createdAt: "2026-12-20T09:00:00Z", updatedAt: "2026-12-20T09:00:00Z", ...patch }) as Invoice;
const now = new Date("2026-12-22T12:00:00Z");

describe("fiscal pending list", () => {
  it("orders by urgency and age and skips what needs nothing", () => {
    const items = buildPending({
      invoices: [invoice({ id: "i1", status: "manual_review" }), invoice({ id: "i2" })],
      notes: [
        note({ id: "a", status: "contingency_pending", contingencyDeadlineAt: "2026-12-22T11:00:00Z" }),
        note({ id: "b", status: "contingency_pending", contingencyDeadlineAt: "2026-12-23T11:00:00Z" }),
        note({ id: "c", status: "cancelling", cancelRequestedAt: "2026-12-22T11:30:00Z" }),
        note({ id: "d", type: "nfe", status: "cancelling", cancelRequestedAt: "2026-12-22T09:00:00Z", number: 7 }),
        note({ id: "e", status: "reconciliation_required" }),
      ],
      gaps: [{ model: "nfe", companyId: "c1", series: 1, start: 3, end: 5 }],
      certificates: [
        { companyId: "c1", companyName: "Loja", validUntil: "2027-01-10T00:00:00Z", daysLeft: 19, expired: false },
        { companyId: "c2", companyName: "Filial", validUntil: "2026-12-01T00:00:00Z", daysLeft: 0, expired: true },
      ],
    }, now);
    expect(items.map((i) => i.kind)).toEqual(["certificate_expired", "contingency_overdue", "contingency", "manual_review", "reconciliation", "cancelling_stuck", "certificate_expiring", "number_gap"]);
    expect(items.find((i) => i.kind === "cancelling_stuck")).toMatchObject({ href: "/app/nfe/d", detail: "NF-e 7/1" });
    expect(items.find((i) => i.kind === "manual_review")).toMatchObject({ href: "/app/invoices/i1", detail: "NFS-e · Ana" });
    expect(items.find((i) => i.kind === "number_gap")?.detail).toBe("NF-e 1: 3–5");
  });
});
