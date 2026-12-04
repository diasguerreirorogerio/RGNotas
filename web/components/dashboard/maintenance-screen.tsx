"use client";

import { Wrench } from "lucide-react";
import { useTranslations } from "next-intl";

/** Shown instead of the page while the platform is in maintenance mode. */
export function MaintenanceScreen({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  const t = useTranslations("Maintenance");
  return (
    <div role="alert" className="flex flex-col items-start gap-4 rounded-[12px] border border-border bg-surface p-6">
      <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-active text-text-2">
        <Wrench size={18} />
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="text-[16px] font-semibold text-text">{t("title")}</h2>
        <p className="whitespace-pre-line text-[14px] text-text-3">{message ?? t("body")}</p>
      </div>
      <button type="button" className="btn btn-secondary" onClick={onRetry}>{t("retry")}</button>
    </div>
  );
}
