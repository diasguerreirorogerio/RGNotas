// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { PRINT_DELAY_MS, printPdf, readAutoPrint, saveAutoPrint } from "@/lib/print";

afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; localStorage.clear(); });

function setup() {
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:receipt"), revokeObjectURL: vi.fn() });
  return new Blob(["%PDF"], { type: "application/pdf" });
}

describe("printPdf", () => {
  it("prints the file from a hidden frame after it loads, then removes the frame", async () => {
    vi.useFakeTimers();
    const blob = setup();
    const done = printPdf(blob);
    const frame = document.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toBe("blob:receipt");
    expect(frame.style.visibility).toBe("hidden");
    const print = vi.fn();
    Object.defineProperty(frame, "contentWindow", { configurable: true, value: { print, focus: vi.fn(), addEventListener: vi.fn() } });
    frame.onload!(new Event("load"));
    expect(print).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PRINT_DELAY_MS);
    await done;
    expect(print).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(document.querySelector("iframe")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:receipt");
  });

  it("fails and cleans up when the frame cannot print", async () => {
    vi.useFakeTimers();
    const done = printPdf(setup());
    const frame = document.querySelector("iframe")!;
    Object.defineProperty(frame, "contentWindow", { configurable: true, value: { focus: vi.fn(), addEventListener: vi.fn(), print: () => { throw new Error("blocked"); } } });
    frame.onload!(new Event("load"));
    const result = expect(done).rejects.toThrow("blocked");
    await vi.advanceTimersByTimeAsync(PRINT_DELAY_MS);
    await result;
    expect(document.querySelector("iframe")).toBeNull();
  });
});

describe("automatic printing choice", () => {
  it("is off by default and kept in this browser", () => {
    expect(readAutoPrint()).toBe(false);
    saveAutoPrint(true);
    expect(readAutoPrint()).toBe(true);
    saveAutoPrint(false);
    expect(readAutoPrint()).toBe(false);
  });
});
