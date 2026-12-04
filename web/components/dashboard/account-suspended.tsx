"use client";

import { Ban } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth";
import { useSupportContacts } from "@/lib/support-contacts-context";

/** Shown instead of the page when the platform team suspended the account. Nothing was deleted. */
export function AccountSuspended() {
  const t = useTranslations("Session");
  const { logout } = useAuth();
  const support = useSupportContacts();
  return (
    <div role="alert" className="flex flex-col items-start gap-4 rounded-[12px] border border-danger/40 bg-surface p-6">
      <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-danger/10 text-danger">
        <Ban size={18} />
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="text-[16px] font-semibold text-text">{t("suspendedTitle")}</h2>
        <p className="text-[14px] text-text-3">{t("suspendedBody")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {support.email && <a href={`mailto:${support.email}`} className="btn btn-primary">{t("suspendedEmail")}</a>}
        {support.whatsappUrl && <a href={support.whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">{t("suspendedWhatsapp")}</a>}
        <button type="button" className="btn btn-secondary" onClick={() => void logout()}>{t("suspendedLogout")}</button>
      </div>
    </div>
  );
}
