/**
 * Printing a PDF without opening it in a new tab: the file goes into a hidden frame of the page and
 * the browser's print is called on it. On a counter computer with Chrome started with
 * `--kiosk-printing`, it goes straight to the default printer (the 80 mm thermal one) with no dialog.
 */

/** Chrome's PDF viewer needs a moment after the frame loads before it can print the pages. */
export const PRINT_DELAY_MS = 400;
/** The frame and its file are removed after printing, or after this time at most. */
export const PRINT_CLEANUP_MS = 60_000;

/**
 * Prints the PDF in a hidden frame. Resolves once the print was asked for; rejects when this browser
 * cannot print from a frame (the caller then opens the file in a new tab).
 */
export function printPdf(blob: Blob, doc: Document = document): Promise<void> {
  const url = URL.createObjectURL(blob);
  const frame = doc.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    frame.remove();
    URL.revokeObjectURL(url);
  };
  return new Promise<void>((resolve, reject) => {
    frame.onload = () => {
      setTimeout(() => {
        try {
          const view = frame.contentWindow;
          if (!view) throw new Error("no frame window");
          view.addEventListener("afterprint", () => setTimeout(cleanup, 1000), { once: true });
          view.focus();
          view.print();
          setTimeout(cleanup, PRINT_CLEANUP_MS);
          resolve();
        } catch (cause) {
          cleanup();
          reject(cause instanceof Error ? cause : new Error("print failed"));
        }
      }, PRINT_DELAY_MS);
    };
    frame.src = url;
    doc.body.appendChild(frame);
  });
}

const AUTO_PRINT_KEY = "rgnotas.pos.autoPrint";

/** This counter prints the receipt as soon as the SEFAZ authorizes it (kept in this browser only). */
export function readAutoPrint(): boolean {
  try { return localStorage.getItem(AUTO_PRINT_KEY) === "1"; } catch { return false; }
}

const listeners = new Set<() => void>();

export function saveAutoPrint(on: boolean): void {
  try { if (on) localStorage.setItem(AUTO_PRINT_KEY, "1"); else localStorage.removeItem(AUTO_PRINT_KEY); } catch { /* blocked storage: asked again next time */ }
  listeners.forEach((listener) => listener());
}

/** For useSyncExternalStore: the choice read on the client only, so the server render never differs. */
export function subscribeAutoPrint(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
