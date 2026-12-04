"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDate } from "@/lib/i18n-helpers";
import { platformAdmin } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

const MIN_REASON = 5;

/**
 * Admin → Usuários → "Excluir conta (LGPD)", at the person's request: their data is erased and
 * the account closed for good. Issued invoices stay only for the legal retention. The admin
 * types the person's e-mail to confirm; the reason goes to the audit trail.
 */
export function AccountDeletion({ userId, email, deletedAt, onDeleted }: { userId: string; email: string; deletedAt: string | null; onDeleted: () => void }) {
  const t = useTranslations("Admin.deletion");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = reason.trim().length >= MIN_REASON && typed.trim().toLowerCase() === email.trim().toLowerCase();

  async function submit() {
    if (!ready || busy) return;
    setBusy(true); setError(null);
    try {
      await platformAdmin.deleteAccount(userId, { reason: reason.trim(), confirmEmail: typed.trim() });
      onDeleted();
    } catch (cause) { setError(apiError(cause, t("error"))); }
    finally { setBusy(false); }
  }

  return (
    <section aria-label={t("title")}>
      <Card className="flex flex-col gap-3 border-danger/40 p-5">
        <h2 className="font-medium">{t("title")}</h2>
        {deletedAt ? (
          <p role="status" className="text-[13.5px] text-text-2">{t("done", { date: formatDate(deletedAt, locale) })}</p>
        ) : (
          <>
            <p className="text-[13.5px] text-text-2">{t("description")}</p>
            {open ? (
              <div className="flex flex-col gap-2 rounded-[10px] border border-border p-3">
                <label className="flex flex-col gap-1 text-[13px]">
                  <span className="text-text-3">{t("reason")}</span>
                  <textarea className="field min-h-[64px]" value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
                </label>
                <label className="flex flex-col gap-1 text-[13px]">
                  <span className="text-text-3">{t("typeEmail", { email })}</span>
                  <input className="field" autoComplete="off" spellCheck={false} value={typed} onChange={(event) => setTyped(event.target.value)} />
                </label>
                {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>{t("cancel")}</Button>
                  <Button variant="danger" size="sm" disabled={!ready} loading={busy} onClick={() => void submit()}>{t("confirm")}</Button>
                </div>
              </div>
            ) : (
              <div><Button variant="danger" size="sm" onClick={() => setOpen(true)}>{t("open")}</Button></div>
            )}
          </>
        )}
      </Card>
    </section>
  );
}
