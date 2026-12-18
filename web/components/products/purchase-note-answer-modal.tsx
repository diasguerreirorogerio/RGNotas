"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { purchaseNotes } from "@/lib/api";
import type { PurchaseNote, PurchaseNoteManifestation } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/** The SEFAZ takes the reason of an "operação não realizada" with 15 to 255 characters. */
export const ANSWER_REASON_MIN = 15;
export const ANSWER_REASON_MAX = 255;
const KINDS: PurchaseNoteManifestation[] = ["confirmed", "unknown", "not_done"];

/**
 * "Responder à SEFAZ": the conclusive answer of the company to a purchase note. It goes once and
 * cannot be taken back here, so the person picks the answer and confirms with the button.
 */
export function PurchaseNoteAnswerModal({ companyId, note, onClose, onAnswered }: {
  companyId: string;
  note: PurchaseNote;
  onClose: () => void;
  onAnswered: (note: PurchaseNote) => void;
}) {
  const t = useTranslations("Products.purchases.answer");
  const apiError = useApiErrorText();
  const [kind, setKind] = useState<PurchaseNoteManifestation | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!kind) return;
    const text = reason.trim();
    if (kind === "not_done" && (text.length < ANSWER_REASON_MIN || text.length > ANSWER_REASON_MAX)) {
      setReasonError(t("reasonInvalid", { min: ANSWER_REASON_MIN, max: ANSWER_REASON_MAX }));
      return;
    }
    setSending(true); setError(null);
    try { onAnswered(await purchaseNotes.manifest(companyId, note.id, kind, kind === "not_done" ? text : undefined)); }
    catch (cause) { setError(apiError(cause, t("failed"))); }
    finally { setSending(false); }
  }

  return (
    <Modal open onClose={onClose} title={t("title", { issuer: note.issuerName })}>
      <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        <p className="text-sm text-text-3">{t("description")}</p>
        <fieldset className="flex flex-col gap-3">
          <legend className="sr-only">{t("legend")}</legend>
          {KINDS.map((option) => (
            <label key={option} className="flex items-start gap-2 text-sm text-text">
              <input type="radio" name="answer" value={option} checked={kind === option} onChange={() => { setKind(option); setReasonError(null); }} className="mt-1" />
              <span>
                <span className="font-medium">{t(`kinds.${option}.label`)}</span>
                <span className="block text-text-3">{t(`kinds.${option}.hint`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {kind === "not_done" && (
          <Field label={t("reason")} hint={t("reasonHint", { min: ANSWER_REASON_MIN, max: ANSWER_REASON_MAX })} error={reasonError ?? undefined} required>
            {(control) => <textarea {...control} className="field resize-y" rows={3} maxLength={ANSWER_REASON_MAX} value={reason} onChange={(event) => { setReason(event.target.value); setReasonError(null); }} />}
          </Field>
        )}
        <p className="text-[13px] text-text-3">{t("once")}</p>
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" disabled={!kind} loading={sending}>{t("send")}</Button>
        </div>
      </form>
    </Modal>
  );
}
