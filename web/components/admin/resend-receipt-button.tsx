"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { platformAdmin } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

const REASON_MIN = 5;
const REASON_MAX = 500;

/** Receipts exist only for plan payments confirmed outside the card (the card's receipt comes from Stripe). */
export function canResendReceipt(payment: { kind: string; provider: string; status: string }): boolean {
  return payment.kind === "plan" && payment.provider !== "stripe" && payment.status === "paid";
}

/** Admin → account → payments: sends the receipt e-mail of one paid plan payment again. */
export function ResendReceiptButton({ tenantId, paymentId }: { tenantId: string; paymentId: string }) {
  const t = useTranslations("Admin.detail");
  const apiError = useApiErrorText();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function close() {
    setOpen(false);
    setReason("");
    setReasonError(null);
    setError(null);
    setDone(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const trimmed = reason.trim();
    if (trimmed.length < REASON_MIN || trimmed.length > REASON_MAX) {
      setReasonError(t("resendReceiptReasonError"));
      return;
    }
    setReasonError(null);
    setSubmitting(true);
    setError(null);
    try {
      const result = await platformAdmin.resendReceipt(tenantId, paymentId, { reason: trimmed });
      setDone(t("resendReceiptDone", { emails: result.sentTo.join(", ") }));
    } catch (cause) {
      setError(apiError(cause, t("resendReceiptError")));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>{t("resendReceipt")}</Button>
      {open && (
        <Modal open onClose={close} title={t("resendReceiptTitle")}>
          {done ? (
            <div className="flex flex-col gap-4">
              <p role="status" className="text-sm text-text">{done}</p>
              <div className="flex justify-end"><Button variant="secondary" onClick={close}>{t("resendReceiptClose")}</Button></div>
            </div>
          ) : (
            <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
              <p className="text-sm text-text-3">{t("resendReceiptDescription")}</p>
              <Field label={t("resendReceiptReason")} hint={t("resendReceiptReasonHint")} error={reasonError ?? undefined} required>
                {(control) => <textarea {...control} className="field resize-y" rows={3} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} />}
              </Field>
              {error && <p role="alert" className="banner banner-danger">{error}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={close}>{t("resendReceiptCancel")}</Button>
                <Button type="submit" disabled={submitting}>{t("resendReceiptConfirm")}</Button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
