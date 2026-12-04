"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { platformAdmin } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

const MIN_REASON = 5;

/**
 * Admin → Usuários → workspace → "Ver como o cliente": opens the customer's dashboard in this
 * workspace, read-only, for 30 minutes. A reason is required and kept in the audit trail.
 */
export function ViewAsCustomer({ userId, tenantId }: { userId: string; tenantId: string }) {
  const t = useTranslations("Admin.viewAs");
  const apiError = useApiErrorText();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = reason.trim().length >= MIN_REASON;

  async function start() {
    if (!ready || busy) return;
    setBusy(true); setError(null);
    try {
      await platformAdmin.impersonate(userId, { tenantId, reason: reason.trim() });
      // A full load: the whole dashboard now runs with the customer's read-only session.
      window.location.assign("/app");
    } catch (cause) {
      setError(apiError(cause, t("error")));
      setBusy(false);
    }
  }

  if (!open) return <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>{t("open")}</Button>;
  return (
    <div className="flex w-full max-w-[420px] flex-col gap-2 rounded-[10px] border border-border p-3">
      <p className="text-[13px] text-text-2">{t("help")}</p>
      <label className="flex flex-col gap-1 text-[13px]">
        <span className="text-text-3">{t("reason")}</span>
        <textarea className="field min-h-[64px]" value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
      </label>
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>{t("cancel")}</Button>
        <Button variant="primary" size="sm" disabled={!ready} loading={busy} onClick={() => void start()}>{t("confirm")}</Button>
      </div>
    </div>
  );
}
