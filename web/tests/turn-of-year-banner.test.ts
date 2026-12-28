import { describe, expect, it } from "vitest";
import { saoPauloDay, turnOfYearAudience } from "@/components/dashboard/turn-of-year-banner";

describe("turn of the year notice", () => {
  it("warns the accounts with a regular regime company and informs Simples and MEI", () => {
    expect(turnOfYearAudience([{ taxRegime: "MEI" }, { taxRegime: "Lucro Presumido" }], "2026-12-28")).toBe("regular");
    expect(turnOfYearAudience([{ taxRegime: "Lucro Real" }], "2027-01-10")).toBe("regular");
    expect(turnOfYearAudience([{ taxRegime: "Simples Nacional" }, { taxRegime: "MEI" }], "2026-12-28")).toBe("simples");
    expect(turnOfYearAudience([{ taxRegime: null }], "2026-12-28")).toBeNull();
    expect(turnOfYearAudience([], "2026-12-28")).toBeNull();
  });

  it("shows only inside the window", () => {
    const list = [{ taxRegime: "Lucro Presumido" as const }];
    expect(turnOfYearAudience(list, "2026-12-14")).toBeNull();
    expect(turnOfYearAudience(list, "2026-12-15")).toBe("regular");
    expect(turnOfYearAudience(list, "2027-01-31")).toBe("regular");
    expect(turnOfYearAudience(list, "2027-02-01")).toBeNull();
  });

  it("counts the day in São Paulo", () => {
    expect(saoPauloDay(new Date("2027-01-01T02:00:00Z"))).toBe("2026-12-31");
    expect(saoPauloDay(new Date("2027-01-01T03:00:00Z"))).toBe("2027-01-01");
  });
});
