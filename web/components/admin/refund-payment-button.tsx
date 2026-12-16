"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { platformAdmin, type PaymentRefundResult } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

const REASON_MIN = 5;
const REASON_MAX = 500;
const PIX_PROVIDERS = ["efi", "woovi", "pix_key"];

/** Only a paid Pix payment is returned here; a card payment is refunded in Stripe. */
export function canRefundPayment(payment: { provider: string; status: string }): boolean {
  return PIX_PROVIDERS.includes(payment.provider) && payment.status === "paid";
}

type Payment = { id: string; kind: string; provider: string; amount: string };

/** Admin → account → payments: returns a whole Pix payment and takes back what it bought. */
export function RefundPaymentButton({ tenantId, payment, onDone }: { tenantId: string; payment: Payment; onDone: () => void }) {
  const t = useTranslations("Admin.detail");
  const apiError = useApiErrorText();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [endPlan, setEndPlan] = useState(false);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<PaymentRefundResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const manual = payment.provider === "pix_key";
  const plan = payment.kind === "plan";

  function close() {
    if (done) onDone();
    setOpen(false);
    setReason("");
    setEndPlan(false);
    setReasonError(null);
    setError(null);
    setDone(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const trimmed = reason.trim();
    if (trimmed.length < REASON_MIN || trimmed.length > REASON_MAX) {
      setReasonError(t("refundReasonError"));
      return;
    }
    setReasonError(null);
    setSubmitting(true);
    setError(null);
    try {
      setDone(await platformAdmin.refundPayment(tenantId, payment.id, { reason: trimmed, endPlan: plan && endPlan }));
    } catch (cause) {
      setError(apiError(cause, t("refundError")));
    } finally {
      setSubmitting(false);
    }
  }

  function summary(result: PaymentRefundResult): string[] {
    const lines = [t(`refundDone_${result.refund}`, { amount: payment.amount })];
    if (payment.kind !== "plan") {
      lines.push(t("refundDoneUnits", { revoked: result.unitsRevoked }));
      if (result.unitsUnrecovered > 0) lines.push(t("refundDoneUnrecovered", { unrecovered: result.unitsUnrecovered }));
    }
    if (result.planEnded) lines.push(t("refundDonePlanEnded"));
    else if (plan) lines.push(t("refundDonePlanKept"));
    if (result.contractCancelled === false) lines.push(t("refundDoneContract"));
    return lines;
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>{t("refund")}</Button>
      {open && (
        <Modal open onClose={close} title={t("refundTitle", { amount: payment.amount })}>
          {done ? (
            <div className="flex flex-col gap-4">
              <div role="status" className="flex flex-col gap-1 text-sm text-text">
                {summary(done).map((line) => <p key={line}>{line}</p>)}
              </div>
              <div className="flex justify-end"><Button variant="secondary" onClick={close}>{t("refundClose")}</Button></div>
            </div>
          ) : (
            <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
              <p className="text-sm text-text-3">{manual ? t("refundDescriptionManual") : t("refundDescription")}</p>
              <p className="text-sm text-text-3">{plan ? t("refundPlanNote") : t("refundUnitsNote")}</p>
              {plan && (
                <label className="flex items-start gap-2 text-sm text-text">
                  <input type="checkbox" className="mt-1" checked={endPlan} onChange={(event) => setEndPlan(event.target.checked)} />
                  <span>{t("refundEndPlan")}</span>
                </label>
              )}
              <Field label={t("refundReason")} hint={t("refundReasonHint")} error={reasonError ?? undefined} required>
                {(control) => <textarea {...control} className="field resize-y" rows={3} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} />}
              </Field>
              {error && <p role="alert" className="banner banner-danger">{error}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={close}>{t("refundCancel")}</Button>
                <Button type="submit" variant="danger" disabled={submitting}>{manual ? t("refundConfirmManual") : t("refundConfirm")}</Button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
