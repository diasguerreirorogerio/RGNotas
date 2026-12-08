"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/i18n-helpers";
import { platformAdmin } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

const MIN_REASON = 5;

/**
 * Admin → Usuários → "Remover verificação em duas etapas": for a person who lost the phone and
 * the recovery codes. They sign in with the e-mail code only and can turn it on again in Settings.
 * The reason goes to the audit trail and the person gets an e-mail about it.
 */
export function TwoFactorReset({ userId, enabledAt, onReset }: { userId: string; enabledAt: string | null; onReset: () => void }) {
  const t = useTranslations("Admin.twoFactor");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = reason.trim().length >= MIN_REASON;

  async function submit() {
    if (!ready || busy) return;
    setBusy(true); setError(null);
    try {
      await platformAdmin.resetTwoFactor(userId, { reason: reason.trim() });
      setOpen(false); setReason(""); onReset();
    } catch (cause) { setError(apiError(cause, t("error"))); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <p className="eyebrow">{t("title")}</p>
      <p>{enabledAt ? t("on", { date: formatDate(enabledAt, locale) }) : t("off")}</p>
      {enabledAt && !open && <Button className="mt-2" variant="secondary" size="sm" onClick={() => setOpen(true)}>{t("open")}</Button>}
      {enabledAt && open && (
        <div className="mt-2 flex flex-col gap-2 rounded-[10px] border border-border p-3">
          <p className="text-[13px] text-text-3">{t("description")}</p>
          <label className="flex flex-col gap-1 text-[13px]">
            <span className="text-text-3">{t("reason")}</span>
            <textarea className="field min-h-[56px]" value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
          </label>
          {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>{t("cancel")}</Button>
            <Button variant="danger" size="sm" disabled={!ready} loading={busy} onClick={() => void submit()}>{t("confirm")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
