// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BarcodeScanButton, BarcodeScanner } from "@/components/ui/barcode-scanner";
import { acceptedCode, barcodeSupported, sameGtin, validGtin } from "@/lib/barcode";
import messages from "@/messages/en.json";

const t = messages.Barcode;

/** A fake camera and a fake BarcodeDetector that answers the queued reads, one per frame. */
function installCamera(reads: Array<Array<{ rawValue: string; format: string }>>, options: { error?: string } = {}) {
  const stop = vi.fn();
  const getUserMedia = vi.fn(async () => {
    if (options.error) throw Object.assign(new Error(options.error), { name: options.error });
    return { getTracks: () => [{ stop }] } as unknown as MediaStream;
  });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  class FakeDetector {
    static getSupportedFormats = async () => ["ean_13", "ean_8", "upc_a", "code_128", "qr_code"];
    constructor(public options: { formats?: string[] }) { FakeDetector.made.push(options.formats ?? []); }
    static made: string[][] = [];
    async detect() { return reads.shift() ?? []; }
  }
  (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector = FakeDetector;
  Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 4 });
  HTMLMediaElement.prototype.play = vi.fn(async () => undefined);
  return { getUserMedia, stop, FakeDetector };
}

const wrap = (node: React.ReactNode) => <NextIntlClientProvider locale="en" messages={messages}>{node}</NextIntlClientProvider>;

beforeEach(() => { vi.useRealTimers(); });
afterEach(() => {
  cleanup();
  delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
});

describe("barcode codes", () => {
  it("checks the GTIN check digit", () => {
    expect(validGtin("7891234567895")).toBe(true);
    expect(validGtin("7891234567890")).toBe(false);
    expect(validGtin("96385074")).toBe(true);
    expect(validGtin("036000291452")).toBe(true);
    expect(validGtin("78912345")).toBe(false);
    expect(validGtin("abc")).toBe(false);
  });

  it("takes product codes only with the right digit, and shop labels as printed", () => {
    expect(acceptedCode({ rawValue: "7891234567895", format: "ean_13" })).toBe("7891234567895");
    expect(acceptedCode({ rawValue: "7891234567890", format: "ean_13" })).toBeNull();
    expect(acceptedCode({ rawValue: " CAM-1 ", format: "code_128" })).toBe("CAM-1");
    expect(acceptedCode({ rawValue: "", format: "code_128" })).toBeNull();
  });

  it("treats the UPC-A and its EAN-13 with a leading zero as the same product", () => {
    expect(sameGtin("036000291452", "0036000291452")).toBe(true);
    expect(sameGtin("7891234567895", "7891234567896")).toBe(false);
  });

  it("is supported only with BarcodeDetector and a camera API", () => {
    expect(barcodeSupported()).toBe(false);
    installCamera([]);
    expect(barcodeSupported()).toBe(true);
  });
});

describe("barcode scanner", () => {
  it("shows no button where the browser cannot read barcodes", () => {
    render(wrap(<BarcodeScanButton onClick={() => {}} />));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("asks for the product formats only, reads one valid code and releases the camera", async () => {
    const { FakeDetector, stop, getUserMedia } = installCamera([[{ rawValue: "7891234567890", format: "ean_13" }], [{ rawValue: "7891234567895", format: "ean_13" }]]);
    const onCode = vi.fn();
    const onClose = vi.fn();
    render(wrap(<BarcodeScanButton onClick={() => {}} />));
    expect(screen.getByRole("button", { name: t.open })).toBeTruthy();
    render(wrap(<BarcodeScanner open onCode={onCode} onClose={onClose} />));
    await waitFor(() => expect(onCode).toHaveBeenCalledWith("7891234567895"), { timeout: 3000 });
    expect(onCode).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalled();
    expect(stop).toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: "environment" } }, audio: false });
    expect(FakeDetector.made[0]).toEqual(["ean_13", "ean_8", "upc_a", "code_128"]);
  });

  it("in continuous mode keeps reading and ignores the same code read again right away", async () => {
    installCamera([
      [{ rawValue: "7891234567895", format: "ean_13" }],
      [{ rawValue: "7891234567895", format: "ean_13" }],
      [{ rawValue: "CAM-1", format: "code_128" }],
    ]);
    const onCode = vi.fn();
    const onClose = vi.fn();
    render(wrap(<BarcodeScanner open continuous onCode={onCode} onClose={onClose} status="Camiseta added to the sale." />));
    await waitFor(() => expect(onCode).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(onCode.mock.calls.map((call) => call[0])).toEqual(["7891234567895", "CAM-1"]);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("Camiseta added to the sale.");
    fireEvent.click(screen.getByRole("button", { name: t.finish }));
    expect(onClose).toHaveBeenCalled();
  });

  it("explains a camera the browser did not allow", async () => {
    installCamera([], { error: "NotAllowedError" });
    render(wrap(<BarcodeScanner open onCode={() => {}} onClose={() => {}} />));
    expect((await screen.findByRole("alert")).textContent).toBe(t.problems.denied);
  });

  it("explains a device without a camera", async () => {
    installCamera([], { error: "NotFoundError" });
    render(wrap(<BarcodeScanner open onCode={() => {}} onClose={() => {}} />));
    await act(async () => {});
    expect((await screen.findByRole("alert")).textContent).toBe(t.problems.noCamera);
  });
});
