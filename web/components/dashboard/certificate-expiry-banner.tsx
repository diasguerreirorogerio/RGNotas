"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldAlert, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { certificates, type CertificateRenewal } from "@/lib/api";

const DISMISS_KEY = "certificate-expiry-dismissed";

/** Day of the dismissal: a closed warning comes back the next day, or when a new company joins it. */
function dismissalKey(rows: CertificateRenewal[]): string {
  return `${new Date().toDateString()}|${rows.map((r) => `${r.companyId}:${r.daysLeft}`).join(",")}`;
}

function readDismissed(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

/**
 * Warns, on every page, about A1 certificates that expire within 30 days or already expired,
 * with a link to each company. Silent when nothing is close or the list cannot be read.
 */
export function CertificateExpiryBanner({ environment }: { environment: string }) {
  const t = useTranslations("CertificateExpiry");
  const locale = useLocale();
  const [rows, setRows] = useState<CertificateRenewal[]>([]);
  const [dismissed, setDismissed] = useState<string | null>(readDismissed);

  useEffect(() => {
    const abort = new AbortController();
    certificates
      .expiring(abort.signal)
      .then((next) => { if (!abort.signal.aborted) setRows(next); })
      .catch(() => { /* A failed read says nothing about the certificates. */ });
    return () => abort.abort();
  }, [environment]);

  if (rows.length === 0) return null;
  const key = dismissalKey(rows);
  // An expired certificate stops the company from issuing: that warning cannot be closed.
  const anyExpired = rows.some((r) => r.expired);
  if (!anyExpired && dismissed === key) return null;
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const when = (row: CertificateRenewal) =>
    row.expired
      ? t("expiredOn", { date: new Date(row.validUntil).toLocaleDateString(tag) })
      : row.daysLeft <= 0
        ? t("today")
        : t("daysLeft", { count: row.daysLeft });

  const close = () => {
    try { localStorage.setItem(DISMISS_KEY, key); } catch { /* private window: closes for this view only */ }
    setDismissed(key);
  };

  return (
    <div role="status" className={`banner ${anyExpired ? "banner-danger" : "banner-warn"} mb-6 flex items-start gap-2.5`}>
      <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <strong className="font-medium text-text">{anyExpired ? t("titleExpired") : t("title", { count: rows.length })}</strong>{" "}
        {t("body")}
        <ul className="mt-1.5 flex flex-col gap-0.5">
          {rows.map((row) => (
            <li key={row.companyId}>
              <Link className="underline underline-offset-2" href={`/app/companies/${row.companyId}#certificado`}>{row.companyName}</Link>
              {": "}{when(row)}
            </li>
          ))}
        </ul>
      </div>
      {!anyExpired && (
        <button type="button" onClick={close} aria-label={t("dismiss")} className="shrink-0 rounded p-0.5 text-text-3 hover:text-text">
          <X size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}
