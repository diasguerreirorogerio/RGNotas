"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { billing as billingApi, type RenewalInfo } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

const DAY_MS = 86_400_000;
/** The notice shows from this many days before the due date (the e-mail may come earlier). */
const SHOW_DAYS = 15;

function formatBrl(cents: number, locale: string): string {
  return (cents / 100).toLocaleString(locale === "pt" ? "pt-BR" : "en-US", { style: "currency", currency: "BRL" });
}
function day(value: Date, locale: string): string {
  return value.toLocaleDateString(locale === "pt" ? "pt-BR" : "en-US", { timeZone: "America/Sao_Paulo" });
}

/** The São Paulo calendar day as a day count, so "today" and "in 3 days" follow the calendar. */
function brtDayNumber(at: number): number {
  const [y, m, d] = new Date(at).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

/** What to say about the renewal, worked out from the clock outside the render. */
export function renewalState(info: RenewalInfo, now: number): { kind: "upcoming" | "today" | "late"; days: number; graceEnds: Date } | null {
  const due = new Date(info.dueDate).getTime();
  const left = brtDayNumber(due) - brtDayNumber(now);
  const graceEnds = new Date(due + info.graceDays * DAY_MS);
  if (left > SHOW_DAYS) return null;
  if (left > 0) return { kind: "upcoming", days: left, graceEnds };
  if (left === 0) return { kind: "today", days: 0, graceEnds };
  if (now >= graceEnds.getTime()) return null;
  return { kind: "late", days: 0, graceEnds };
}

/**
 * Billing page: the renewal invoice of a paid plan near its due date, with the PDF to download and,
 * for a plan paid by hand inside the renewal window, the button to pay it.
 */
export function RenewalNotice({ info, state, canPay, onPay }: {
  info: RenewalInfo;
  state: NonNullable<ReturnType<typeof renewalState>>;
  canPay: boolean;
  onPay: () => void;
}) {
  const t = useTranslations("Billing.renewal");
  const locale = useLocale();
  const { error: toastError } = useToast();
  const [downloading, setDownloading] = useState(false);
  const automatic = info.method === "card" || info.method === "pix_auto";
  const values = { amount: formatBrl(info.amountCents, locale), date: day(new Date(info.dueDate), locale), days: state.days, until: day(state.graceEnds, locale) };

  async function download() {
    setDownloading(true);
    try {
      const blob = await billingApi.renewalInvoice();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `fatura-${info.dueDate.slice(0, 10)}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toastError(t("downloadError"));
    } finally {
      setDownloading(false);
    }
  }

  const text = automatic
    ? t(info.method === "card" ? "automaticCard" : "automaticPix", values)
    : state.kind === "upcoming" ? t("upcoming", values)
    : state.kind === "today" ? t("today", values)
    : t("late", values);

  return (
    <div role="status" data-testid="renewal-notice" className={`banner ${state.kind === "late" && !automatic ? "banner-danger" : "banner-info"} flex flex-wrap items-center justify-between gap-3`}>
      <span>{text}</span>
      <span className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" loading={downloading} onClick={() => void download()}>{!downloading && <Download size={14} aria-hidden />}{t("download")}</Button>
        {!automatic && canPay && info.renewable && <Button variant="accent" size="sm" data-testid="renewal-pay" onClick={onPay}>{t("pay")}</Button>}
      </span>
    </div>
  );
}
