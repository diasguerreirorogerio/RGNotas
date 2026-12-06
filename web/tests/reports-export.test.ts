import { describe, expect, it } from "vitest";
import { presetRange } from "@/lib/report-period";
import { reportTables, tableCsv, type ReportLabels, type RevenueReport } from "@/lib/reports";
import { buildXlsx, columnName } from "@/lib/xlsx";

const labels = Object.fromEntries(["month", "customer", "taxId", "kind", "code", "description", "quantity", "notes", "amount", "service", "product", "anonymous", "nfse", "nfe", "nfce", "byMonth", "byCustomer", "byItem"].map((k) => [k, k])) as unknown as ReportLabels;

describe("report period presets", () => {
  it("counts from today in São Paulo", () => {
    expect(presetRange("thisMonth", "2026-12-06")).toEqual({ from: "2026-12-01", to: "2026-12-06" });
    expect(presetRange("lastMonth", "2026-01-15")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(presetRange("lastMonth", "2028-03-01")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(presetRange("last12Months", "2026-12-06")).toEqual({ from: "2026-01-01", to: "2026-12-06" });
    expect(presetRange("last12Months", "2026-05-06")).toEqual({ from: "2025-06-01", to: "2026-05-06" });
    expect(presetRange("lastYear", "2026-05-06")).toEqual({ from: "2025-01-01", to: "2025-12-31" });
  });
});

describe("report export", () => {
  const report = {
    byMonth: [], byItem: [],
    byCustomer: [{ taxId: null, name: null, count: 2, amountCents: 30050 }, { taxId: "1", name: "=SOMA(A1)", count: 1, amountCents: 100 }],
  } as unknown as RevenueReport;

  it("writes amounts in reais, the unidentified consumers by name, and never a formula", () => {
    const rows = reportTables(report, labels).byCustomer;
    expect(rows[1]).toEqual(["anonymous", "", 2, 300.5]);
    const csv = tableCsv(rows);
    expect(csv.startsWith("﻿customer;taxId;notes;amount\r\n")).toBe(true);
    expect(csv).toContain("anonymous;;2;300,5\r\n");
    expect(csv).toContain("'=SOMA(A1);1;1;1\r\n");
  });

  it("builds a zip with the workbook parts", () => {
    const bytes = buildXlsx([{ name: "Por mês", rows: [["a", 1]] }, { name: "x/y", rows: [] }]);
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe("PK");
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("xl/workbook.xml");
    expect(text).toContain('<sheet name="Por mês"');
    expect(text).toContain('<sheet name="x y"');
    expect(text).toContain('<c r="B1"><v>1</v></c>');
  });

  it("names the columns like a spreadsheet", () => {
    expect([0, 25, 26, 51, 52, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  });
});
