"use client";

import Link from "next/link";
import { Ban, CreditCard } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth";
import type { SuspensionKind } from "@/lib/api";
import { useSupportContacts } from "@/lib/support-contacts-context";

/**
 * Shown instead of the page when the account is suspended. Nothing was deleted. Suspended by the
 * platform team: contact support. Suspended for an unpaid plan: pay on the billing page, and the
 * account comes back by itself.
 */
export function AccountSuspended({ kind = "admin" }: { kind?: SuspensionKind }) {
  const t = useTranslations("Session");
  const { logout } = useAuth();
  const support = useSupportContacts();
  const unpaid = kind === "nonpayment";
  return (
    <div role="alert" className="flex flex-col items-start gap-4 rounded-[12px] border border-danger/40 bg-surface p-6">
      <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-danger/10 text-danger">
        {unpaid ? <CreditCard size={18} /> : <Ban size={18} />}
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="text-[16px] font-semibold text-text">{t(unpaid ? "unpaidTitle" : "suspendedTitle")}</h2>
        <p className="text-[14px] text-text-3">{t(unpaid ? "unpaidBody" : "suspendedBody")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {unpaid && <Link href="/app/billing" className="btn btn-primary">{t("unpaidPay")}</Link>}
        {support.email && <a href={`mailto:${support.email}`} className={unpaid ? "btn btn-secondary" : "btn btn-primary"}>{t("suspendedEmail")}</a>}
        {support.whatsappUrl && <a href={support.whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">{t("suspendedWhatsapp")}</a>}
        <button type="button" className="btn btn-secondary" onClick={() => void logout()}>{t("suspendedLogout")}</button>
      </div>
    </div>
  );
}
