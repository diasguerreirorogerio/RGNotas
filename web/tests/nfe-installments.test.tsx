// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/messages/en.json";
import { addDays, emptyForm, splitInstallments, toCreateInput } from "@/lib/nfe-form";
import { NfeInstallmentsFields } from "@/components/nfe/nfe-installments-fields";

describe("installments of the NF-e", () => {
  it("adds days on the calendar", () => {
    expect(addDays("2027-01-31", 30)).toBe("2027-03-02");
    expect(addDays("2026-12-20", 0)).toBe("2026-12-20");
  });

  it("splits the total so the sum is exact, with the leftover cents on the first", () => {
    expect(splitInstallments(100, 3, "2027-01-10")).toEqual([
      { dueDate: "2027-01-10", amount: "33,34" },
      { dueDate: "2027-02-09", amount: "33,33" },
      { dueDate: "2027-03-11", amount: "33,33" },
    ]);
    expect(splitInstallments(0, 3, "2027-01-10")).toEqual([]);
  });

  it("sends the installments only on a normal note, leaving empty rows out", () => {
    const form = { ...emptyForm("c1"), installments: [{ dueDate: "2027-01-10", amount: "50,00" }, { dueDate: "", amount: "" }] };
    expect(toCreateInput(form).billing).toEqual({ installments: [{ dueDate: "2027-01-10", amount: 50 }] });
    expect(toCreateInput({ ...form, finNfe: "4", references: "x" })).not.toHaveProperty("billing");
    expect(toCreateInput(emptyForm("c1"))).not.toHaveProperty("billing");
  });

  it("creates the installments from the total and shows their sum", () => {
    const onChange = vi.fn();
    const { rerender } = render(<NextIntlClientProvider locale="en" messages={messages}><NfeInstallmentsFields installments={[]} onChange={onChange} total={90} today="2026-12-20" error={() => undefined} /></NextIntlClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: /Create installments/ }));
    expect(onChange).toHaveBeenCalledWith(splitInstallments(90, 3, "2027-01-19"));
    rerender(<NextIntlClientProvider locale="en" messages={messages}><NfeInstallmentsFields installments={splitInstallments(90, 3, "2027-01-19")} onChange={onChange} total={90} today="2026-12-20" error={() => undefined} /></NextIntlClientProvider>);
    expect(screen.getByRole("status").textContent).toContain("90.00");
  });
});
