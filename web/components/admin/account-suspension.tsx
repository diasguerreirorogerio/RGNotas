"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/i18n-helpers";
import { platformAdmin, type PlatformWorkspace } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

const MIN_REASON = 5;

/**
 * Admin → Usuários → workspace: suspend the account (it stops using the dashboard, API keys, MCP
 * and schedules; nothing is deleted) or reactivate it. A reason is required and kept in the audit.
 */
export function AccountSuspension({ workspace, onChanged }: { workspace: PlatformWorkspace; onChanged: () => void }) {
  const t = useTranslations("Admin.suspension");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suspended = workspace.suspension;
  const ready = reason.trim().length >= MIN_REASON;

  async function submit() {
    if (!ready || saving) return;
    setSaving(true); setError(null);
    try {
      if (suspended) await platformAdmin.reactivateAccount(workspace.tenantId, { reason: reason.trim() });
      else await platformAdmin.suspendAccount(workspace.tenantId, { reason: reason.trim() });
      setOpen(false); setReason("");
      onChanged();
    } catch (cause) { setError(apiError(cause, t("error"))); }
    finally { setSaving(false); }
  }

  return (
    <div className="flex flex-col gap-3">
      {!suspended && <p className="text-[13.5px] text-text-2">{t("active")}</p>}
      {suspended && (
        <div role="status" className="flex flex-col gap-1 rounded-[10px] border border-danger/40 bg-danger/10 p-3 text-[13.5px]">
          <span className="flex items-center gap-2"><Badge variant="danger">{t("badge")}</Badge>{t("since", { date: formatDate(suspended.since, locale) })}</span>
          {suspended.reason && <span className="text-text-2">{t("reasonShown", { reason: suspended.reason })}</span>}
        </div>
      )}
      {open ? (
        <div className="flex flex-col gap-2 rounded-[10px] border border-border p-3">
          <p className="text-[13px] text-text-2">{t(suspended ? "reactivateHelp" : "suspendHelp")}</p>
          <label className="flex flex-col gap-1 text-[13px]">
            <span className="text-text-3">{t("reason")}</span>
            <textarea className="field min-h-[72px]" value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
          </label>
          {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => { setOpen(false); setError(null); }}>{t("cancel")}</Button>
            <Button variant={suspended ? "accent" : "danger"} size="sm" disabled={!ready} loading={saving} onClick={() => void submit()}>{t(suspended ? "confirmReactivate" : "confirmSuspend")}</Button>
          </div>
        </div>
      ) : (
        <div><Button variant="secondary" size="sm" onClick={() => setOpen(true)}>{t(suspended ? "reactivate" : "suspend")}</Button></div>
      )}
    </div>
  );
}
