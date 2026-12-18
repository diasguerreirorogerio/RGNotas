"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { ScanBarcode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { acceptedCode, barcodeSupported, createBarcodeDetector } from "@/lib/barcode";

const noop = () => () => {};
/** True in a browser that can read barcodes with the camera; false on the server and elsewhere. */
export function useBarcodeSupport(): boolean {
  return useSyncExternalStore(noop, barcodeSupported, () => false);
}

/** How often a frame is read, and how long the same code is ignored after a read in continuous mode. */
const READ_EVERY_MS = 200;
const SAME_CODE_PAUSE_MS = 1500;

type Problem = "denied" | "noCamera" | "failed";

/**
 * The camera, reading product barcodes. `onCode` gets each accepted code; in `continuous` mode the
 * camera stays on for the next product (a counter scanning one item after the other), otherwise it
 * closes after the first read. The camera is released when the dialog closes.
 */
export function BarcodeScanner({ open, onClose, onCode, continuous = false, status }: {
  open: boolean;
  onClose: () => void;
  /** Returns nothing; in continuous mode the caller shows what happened through `status`. */
  onCode: (code: string) => void;
  continuous?: boolean;
  /** A line under the video, such as the product just added. */
  status?: string | null;
}) {
  const t = useTranslations("Barcode");
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const onCodeRef = useRef(onCode);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCodeRef.current = onCode; onCloseRef.current = onClose; }, [onCode, onClose]);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    let last: { code: string; at: number } | null = null;

    const stop = () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };

    void (async () => {
      const detector = await createBarcodeDetector();
      if (stopped) return;
      if (!detector) { setProblem("failed"); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      } catch (cause) {
        if (stopped) return;
        const name = (cause as { name?: string } | null)?.name;
        setProblem(name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" || name === "OverconstrainedError" ? "noCamera" : "failed");
        return;
      }
      if (stopped) { stream.getTracks().forEach((track) => track.stop()); return; }
      const element = video.current;
      if (!element) return;
      element.srcObject = stream;
      try { await element.play(); } catch { /* autoplay refusal: the frames still arrive muted */ }

      const read = async () => {
        if (stopped) return;
        try {
          if (element.readyState >= 2) {
            for (const found of await detector.detect(element)) {
              const code = acceptedCode(found);
              if (!code) continue;
              const now = Date.now();
              if (last && last.code === code && now - last.at < SAME_CODE_PAUSE_MS) break;
              last = { code, at: now };
              onCodeRef.current(code);
              if (!continuous) { stop(); onCloseRef.current(); return; }
              break;
            }
          }
        } catch { /* a frame that could not be read: try the next one */ }
        if (!stopped) timer = setTimeout(() => void read(), READ_EVERY_MS);
      };
      void read();
    })();

    return stop;
  }, [open, continuous]);

  const close = () => { setProblem(null); onClose(); };

  return (
    <Modal open={open} onClose={close} title={t("title")}>
      <div className="flex flex-col gap-3">
        {problem ? (
          <p role="alert" className="banner banner-warn">{t(`problems.${problem}`)}</p>
        ) : (
          <>
            <video ref={video} muted playsInline aria-label={t("video")} className="aspect-[4/3] w-full rounded-md bg-black object-cover" />
            <p className="text-[13px] text-text-3">{continuous ? t("hintContinuous") : t("hint")}</p>
          </>
        )}
        {status && <p role="status" className="text-[13px] text-text">{status}</p>}
        <div className="flex justify-end">
          <Button type="button" variant="secondary" onClick={close}>{continuous ? t("finish") : t("cancel")}</Button>
        </div>
      </div>
    </Modal>
  );
}

/** The camera button beside a search field; nothing at all where the browser cannot read barcodes. */
export function BarcodeScanButton({ onClick, label }: { onClick: () => void; label?: string }) {
  const t = useTranslations("Barcode");
  const supported = useBarcodeSupport();
  if (!supported) return null;
  return (
    <Button type="button" variant="secondary" onClick={onClick} aria-label={label ?? t("open")}>
      <ScanBarcode size={16} aria-hidden /> <span className="hidden sm:inline">{t("button")}</span>
    </Button>
  );
}
