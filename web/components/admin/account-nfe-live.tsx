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
 * Admin → Usuários → workspace: release NF-e and NFC-e production for this account, or take it
 * back. It only counts while the platform switch (NFE_PRODUCTION_ENABLED) is on. A reason is
 * required and kept in the audit.
 */
export function AccountNfeLive({ workspace, onChanged }: { workspace: PlatformWorkspace; onChanged: () => void }) {
  const t = useTranslations("Admin.nfeLive");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const since = workspace.nfeLiveEnabledAt ?? null;
  const ready = reason.trim().length >= MIN_REASON;

  async function submit() {
    if (!ready || saving) return;
    setSaving(true); setError(null);
    try {
      await platformAdmin.setNfeLive(workspace.tenantId, { enabled: !since, reason: reason.trim() });
      setOpen(false); setReason("");
      onChanged();
    } catch (cause) { setError(apiError(cause, t("error"))); }
    finally { setSaving(false); }
  }

  return (
    <div className="flex flex-col gap-3">
      {since
        ? <p role="status" className="flex items-center gap-2 text-[13.5px]"><Badge variant="accent">{t("badge")}</Badge>{t("since", { date: formatDate(since, locale) })}</p>
        : <p className="text-[13.5px] text-text-2">{t("off")}</p>}
      <p className="text-[12.5px] text-text-3">{t("help")}</p>
      {open ? (
        <div className="flex flex-col gap-2 rounded-[10px] border border-border p-3">
          <p className="text-[13px] text-text-2">{t(since ? "revokeHelp" : "releaseHelp")}</p>
          <label className="flex flex-col gap-1 text-[13px]">
            <span className="text-text-3">{t("reason")}</span>
            <textarea className="field min-h-[72px]" value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
          </label>
          {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => { setOpen(false); setError(null); }}>{t("cancel")}</Button>
            <Button variant={since ? "danger" : "accent"} size="sm" disabled={!ready} loading={saving} onClick={() => void submit()}>{t(since ? "confirmRevoke" : "confirmRelease")}</Button>
          </div>
        </div>
      ) : (
        <div><Button variant="secondary" size="sm" onClick={() => setOpen(true)}>{t(since ? "revoke" : "release")}</Button></div>
      )}
    </div>
  );
}
