"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CircleCheck, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { billing } from "@/lib/api";
import type { PaymentRecord } from "@/lib/types";
import { usePlans } from "@/components/pricing/plans-context";
import { formatBRL } from "@/components/pricing/plan-picker";

const DISMISS_KEY = "plan-paid-dismissed";
/** How long the confirmation stays on screen after the payment. */
const SHOW_MS = 3 * 24 * 60 * 60 * 1000;

function readDismissed(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

/** The newest plan payment of the last 3 days, if any. */
export function recentPlanPayment(payments: PaymentRecord[], now = Date.now()): PaymentRecord | null {
  return (
    payments
      .filter((p) => p.kind === "plan" && p.paidAt && now - new Date(p.paidAt).getTime() < SHOW_MS)
      .sort((a, b) => new Date(b.paidAt!).getTime() - new Date(a.paidAt!).getTime())[0] ?? null
  );
}

/**
 * Confirms, on every page, that the plan was paid: which plan, how much and when, with a link to
 * the billing page. Shown for 3 days or until closed; silent when the history cannot be read.
 */
export function PlanPaidBanner({ environment }: { environment: string }) {
  const t = useTranslations("PlanPaid");
  const locale = useLocale();
  const plans = usePlans();
  const [payment, setPayment] = useState<PaymentRecord | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(readDismissed);

  useEffect(() => {
    const abort = new AbortController();
    // Started inside a promise, so even a failure to start stays a quiet failure.
    Promise.resolve()
      .then(() => billing.payments(abort.signal))
      .then((rows) => { if (!abort.signal.aborted) setPayment(recentPlanPayment(rows)); })
      .catch(() => { /* No history, no confirmation. */ });
    return () => abort.abort();
  }, [environment]);

  if (!payment || dismissed === payment.id) return null;
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const name = plans.find((p) => p.slug === payment.planSlug)?.name ?? payment.planSlug ?? "";
  const close = () => {
    try { localStorage.setItem(DISMISS_KEY, payment.id); } catch { /* private window: closes for this view only */ }
    setDismissed(payment.id);
  };

  return (
    <div role="status" data-testid="plan-paid-banner" className="banner banner-ok mb-6 flex items-start gap-2.5">
      <CircleCheck size={16} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <strong className="font-medium text-text">{t("title", { plan: name })}</strong>{" "}
        {t(payment.provider === "stripe" ? "bodyCard" : "body", {
          amount: formatBRL(payment.amountCents),
          date: new Date(payment.paidAt!).toLocaleDateString(tag, { timeZone: "America/Sao_Paulo" }),
        })}{" "}
        <Link className="underline underline-offset-2" href="/app/billing">{t("link")}</Link>
      </div>
      <button type="button" onClick={close} aria-label={t("dismiss")} className="shrink-0 rounded p-0.5 text-text-3 hover:text-text">
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}
