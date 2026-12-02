// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NfeSequencesCard } from "@/components/companies/nfe-sequences-card";
import { ApiError } from "@/lib/api";
import messages from "@/messages/pt.json";

const mocks = vi.hoisted(() => ({ list: vi.fn(), set: vi.fn() }));
vi.mock("@/lib/nfe", async (original) => ({
  ...(await original<typeof import("@/lib/nfe")>()),
  listNfeSequences: mocks.list,
  setNfeNextNumber: mocks.set,
}));

const rows = [
  { model: 55, type: "nfe", series: 1, lastNumber: 120, nextNumber: 121, isDefault: true },
  { model: 65, type: "nfce", series: 1, lastNumber: 0, nextNumber: 1, isDefault: true },
];
const renderCard = (canManage = true) => render(<NextIntlClientProvider locale="pt" messages={messages}><NfeSequencesCard companyId="c1" canManage={canManage} /></NextIntlClientProvider>);
const nextInput = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;

beforeEach(() => { vi.clearAllMocks(); mocks.list.mockResolvedValue(rows); });
afterEach(cleanup);

describe("NfeSequencesCard", () => {
  it("shows the last number used and the next number of each series", async () => {
    renderCard();
    await screen.findByText("Último número usado: 120");
    expect(nextInput(/Próximo número – NF-e série 1/).value).toBe("121");
    expect(screen.getByText("Nenhum número usado ainda")).toBeTruthy();
  });

  it("saves a new next number and says which number the next note takes", async () => {
    mocks.set.mockResolvedValue({ ...rows[0], lastNumber: 1200, nextNumber: 1201 });
    renderCard();
    fireEvent.change(await screen.findByLabelText(/Próximo número – NF-e série 1/), { target: { value: "1201" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Salvar" })[0]);
    await screen.findByText("Pronto: a próxima nota desta série sai com o número 1201.");
    expect(mocks.set).toHaveBeenCalledWith("c1", 55, 1, 1201);
  });

  it("explains a refused number with the minimum accepted", async () => {
    mocks.set.mockRejectedValue(new ApiError(422, "below", "NFE_NUMBER_BELOW_CURRENT", undefined, [{ field: "nextNumber", code: "NFE_NUMBER_BELOW_CURRENT", message: "x", minimum: 121 }]));
    renderCard();
    fireEvent.change(await screen.findByLabelText(/Próximo número – NF-e série 1/), { target: { value: "50" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Salvar" })[0]);
    await screen.findByText("Esse número já foi usado nesta série. O próximo número precisa ser 121 ou maior.");
  });

  it("sets another series that has no notes yet", async () => {
    mocks.set.mockResolvedValue({ model: 65, type: "nfce", series: 3, lastNumber: 499, nextNumber: 500, isDefault: false });
    renderCard();
    await screen.findByText("Último número usado: 120");
    fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: "65" } });
    fireEvent.change(screen.getByLabelText("Série"), { target: { value: "3" } });
    const form = screen.getByText("Outra série (ainda sem notas aqui):").closest("form")!;
    fireEvent.change(form.querySelectorAll("input")[1], { target: { value: "500" } });
    fireEvent.submit(form);
    await waitFor(() => expect(mocks.set).toHaveBeenCalledWith("c1", 65, 3, 500));
  });

  it("is read only without permission to manage", async () => {
    renderCard(false);
    await screen.findByText("Último número usado: 120");
    expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
    expect(nextInput(/Próximo número – NF-e série 1/).disabled).toBe(true);
  });
});
