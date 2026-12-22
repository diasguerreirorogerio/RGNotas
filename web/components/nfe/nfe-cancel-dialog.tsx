"use client";

import { useTranslations } from "next-intl";
import { cancelNfe, JUSTIFICATION_MAX, JUSTIFICATION_MIN, type NfeDocument } from "@/lib/nfe";
import { NfeReasonDialog } from "./nfe-reason-dialog";

interface NfeCancelDialogProps {
  nfe: Pick<NfeDocument, "id"> & Partial<Pick<NfeDocument, "type" | "accessKey">>;
  open: boolean;
  onClose: () => void;
  onCancelled: (updated: NfeDocument) => void;
}

/** The 35th digit of the key is `tpEmis`: 1 normal, 9 off-line. Only a normal NFC-e is cancelled by substitution. */
const isNormalNfce = (nfe: NfeCancelDialogProps["nfe"]) => nfe.type === "nfce" && nfe.accessKey?.[34] === "1";
/** The key of an off-line NFC-e: 44 digits, model 65, `tpEmis` 9. */
export const isOfflineNfceKey = (key: string) => /^\d{44}$/.test(key) && key.slice(20, 22) === "65" && key[34] === "9";

/**
 * Cancels an authorized NF-e or NFC-e at the SEFAZ: asks for the justification (15 to 255 characters). A NFC-e issued
 * normally may also take the key of the off-line NFC-e that replaced it (cancellation by substitution, up to 168 hours).
 */
export function NfeCancelDialog({ nfe, open, onClose, onCancelled }: NfeCancelDialogProps) {
  const t = useTranslations("Nfe.cancel");
  const substitution = isNormalNfce(nfe);
  return (
    <NfeReasonDialog
      open={open}
      onClose={onClose}
      title={t("title")}
      description={t("description")}
      label={t("label")}
      submitLabel={t("submit")}
      min={JUSTIFICATION_MIN}
      max={JUSTIFICATION_MAX}
      danger
      extra={substitution ? { label: t("substituteLabel"), hint: t("substituteHint"), invalid: t("substituteInvalid"), validExtra: isOfflineNfceKey } : undefined}
      onSubmit={async (justification, substituteKey) => onCancelled(await (substituteKey ? cancelNfe(nfe.id, justification, substituteKey) : cancelNfe(nfe.id, justification)))}
    />
  );
}
