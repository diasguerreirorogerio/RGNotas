// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/messages/en.json";
import { emptyForm, emptyTransport, toCreateInput, toTransportInput, transportFromDocument } from "@/lib/nfe-form";
import { NfeTransportFields } from "@/components/nfe/nfe-transport-fields";

describe("freight of the NF-e", () => {
  it("no transport (9) sends no transport at all", () => {
    expect(toTransportInput(emptyTransport())).toBeUndefined();
    expect(toCreateInput(emptyForm("c1"))).not.toHaveProperty("transport");
  });

  it("sends the carrier, the vehicle and one line of volumes, leaving out what is empty", () => {
    const input = toTransportInput({
      ...emptyTransport(), modFrete: "0", carrierTaxId: "11.222.333/0001-81", carrierName: " Transportes ", carrierState: "go",
      plate: "abc1d23", quantity: "2", species: "CAIXA", netWeight: "10,5", grossWeight: "1.234,567",
    });
    expect(input).toEqual({
      modFrete: 0,
      carrier: { taxId: "11.222.333/0001-81", name: "Transportes", state: "GO" },
      vehicle: { plate: "ABC1D23" },
      volumes: [{ quantity: 2, species: "CAIXA", netWeight: 10.5, grossWeight: 1234.567 }],
    });
  });

  it("a mode with nothing else sends only the mode", () => {
    expect(toTransportInput({ ...emptyTransport(), modFrete: "1" })).toEqual({ modFrete: 1 });
  });

  it("reads the freight of a note back into the form", () => {
    const form = transportFromDocument({ modFrete: 1, carrier: { name: "Transportes" }, vehicle: { plate: "ABC1234" }, volumes: [{ quantity: 3, netWeight: "12.500", grossWeight: "13.000" }] });
    expect(form).toMatchObject({ modFrete: "1", carrierName: "Transportes", plate: "ABC1234", quantity: "3", netWeight: "12,5", grossWeight: "13" });
    expect(transportFromDocument({ modFrete: 9 })).toEqual(emptyTransport());
    expect(transportFromDocument(undefined)).toEqual(emptyTransport());
  });

  it("shows the carrier fields only when there is freight", () => {
    const onChange = vi.fn();
    const { rerender } = render(<NextIntlClientProvider locale="en" messages={messages}><NfeTransportFields value={emptyTransport()} onChange={onChange} error={() => undefined} /></NextIntlClientProvider>);
    expect(screen.queryByLabelText(/Carrier name/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Who pays the freight/), { target: { value: "1" } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ modFrete: "1" }));
    rerender(<NextIntlClientProvider locale="en" messages={messages}><NfeTransportFields value={{ ...emptyTransport(), modFrete: "1" }} onChange={onChange} error={(field) => (field === "transport.vehicle.plate" ? "Bad plate" : undefined)} /></NextIntlClientProvider>);
    expect(screen.getByLabelText(/Carrier name/)).toBeTruthy();
    expect(screen.getByText("Bad plate")).toBeTruthy();
  });
});
