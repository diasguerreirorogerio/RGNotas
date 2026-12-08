"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { ApiError } from "@/lib/api";

/** Groups the base32 secret in blocks of four so it is easier to type by hand. */
export function formatSecret(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

/** Accepts a 6-digit app code or a recovery code (letters, digits and a dash). */
export function cleanTwoFactorCode(value: string): string {
  const trimmed = value.trim();
  if (/^[\d\s]+$/.test(trimmed)) return trimmed.replace(/\s/g, "").slice(0, 6);
  return trimmed.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 20);
}

export function canSubmitTwoFactorCode(value: string): boolean {
  return /^\d{6}$/.test(value) || value.replace(/-/g, "").length >= 10;
}

/** Message key (inside the TwoFactor namespace) for an error of the two-step endpoints. */
export function twoFactorErrorKey(cause: unknown): string | null {
  if (!(cause instanceof ApiError)) return null;
  const code = cause.code?.replace(/^ERROR_/, "");
  if (code === "TWO_FACTOR_CODE_INVALID") return "errors.invalidCode";
  if (code === "TWO_FACTOR_TOO_MANY_ATTEMPTS") return "errors.tooManyAttempts";
  if (code === "TWO_FACTOR_CHALLENGE_EXPIRED" || cause.status === 401) return "errors.expired";
  if (code === "TWO_FACTOR_REQUIRED") return "errors.required";
  if (cause.status === 429) return "errors.tooManyAttempts";
  return null;
}

export function TwoFactorQr({ otpauthUrl, secret }: { otpauthUrl: string; secret: string }) {
  const t = useTranslations("TwoFactor");
  const [src, setSrc] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(otpauthUrl, { margin: 1, width: 360, errorCorrectionLevel: "M" })
      .then((url) => { if (!cancelled) setSrc(url); })
      .catch(() => { if (!cancelled) setSrc(null); });
    return () => { cancelled = true; };
  }, [otpauthUrl]);
  const copy = () => {
    void navigator.clipboard?.writeText(secret).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined);
  };
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex h-[180px] w-[180px] items-center justify-center rounded-xl bg-white p-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {src ? <img src={src} alt={t("qrAlt")} width={164} height={164} /> : <span className="text-[12px] text-neutral-500">…</span>}
      </div>
      <p className="text-center text-[12.5px] text-text-3">{t("manualEntry")}</p>
      <button type="button" onClick={copy} className="flex items-center gap-2 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-2 font-mono text-[12.5px] tracking-wide text-text hover:bg-white/[0.06]" aria-label={t("copySecret")}>
        <span data-testid="two-factor-secret">{formatSecret(secret)}</span>
        {copied ? <Check className="h-3.5 w-3.5 text-accent" /> : <Copy className="h-3.5 w-3.5 text-text-3" />}
      </button>
    </div>
  );
}

export function RecoveryCodesList({ codes }: { codes: string[] }) {
  const t = useTranslations("TwoFactor");
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined);
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([`${t("recoveryFileHeader")}\n\n${text}\n`], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url; link.download = "recovery-codes.txt"; link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] leading-relaxed text-text-3">{t("recoveryIntro")}</p>
      <ul className="grid grid-cols-2 gap-2 rounded-xl border border-white/[0.07] bg-[#101010] p-3 font-mono text-[13px]" data-testid="recovery-codes">
        {codes.map((code) => <li key={code} className="text-center text-text">{code}</li>)}
      </ul>
      <div className="flex gap-2">
        <button type="button" onClick={copy} className="btn btn-secondary flex-1 justify-center gap-2">
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? t("copied") : t("copyCodes")}
        </button>
        <button type="button" onClick={download} className="btn btn-secondary flex-1 justify-center gap-2">
          <Download className="h-4 w-4" />{t("downloadCodes")}
        </button>
      </div>
    </div>
  );
}
