"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Copy, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { invoices, pixCharges } from "@/lib/api";
import { useApiErrorText } from "@/lib/use-api-error";
import { whatsappPhone, whatsappUrl } from "@/lib/whatsapp";

interface ShareWhatsAppDialogProps {
  invoiceId: string;
  /** How the note is called in the message, such as "NF-e 77" or "NFS-e". */
  noteLabel: string;
  customerName?: string | null;
  open: boolean;
  onClose: () => void;
}

/**
 * Sends the authorized note by WhatsApp: the message carries the permanent link of the note (the
 * same the e-mail has), and WhatsApp opens on the person's phone or computer to send it.
 */
export function ShareWhatsAppDialog({ invoiceId, noteLabel, customerName, open, onClose }: ShareWhatsAppDialogProps) {
  const t = useTranslations("ShareWhatsApp");
  const toast = useToast();
  const apiError = useApiErrorText();
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    // An open Pix charge of the note goes in the same message (no charge, or no access to it, is fine).
    Promise.all([invoices.shareLink(invoiceId), pixCharges.get(invoiceId).catch(() => null)])
      .then(([links, charge]) => {
        if (!active) return;
        const name = customerName?.trim().split(/\s+/)[0];
        const text = t("message", { greeting: name ? t("greetingName", { name }) : t("greeting"), note: noteLabel, pdf: links.pdf, xml: links.xml });
        const pay = charge?.status === "open" ? charge.pix?.paymentLink : null;
        setMessage(pay ? `${text}\n\n${t("pixLine", { link: pay })}` : text);
      })
      .catch((cause: unknown) => { if (active) setError(apiError(cause, t("failed"))); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // The link is asked once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, invoiceId]);

  const typed = phone.trim() !== "";
  const number = whatsappPhone(phone);
  const phoneInvalid = typed && number === null;
  const ready = !loading && !error && message.trim() !== "" && !phoneInvalid;

  async function copy() {
    try { await navigator.clipboard.writeText(message); toast.success(t("copied")); }
    catch { toast.error(t("copyFailed")); }
  }

  return (
    <Modal open={open} onClose={onClose} title={t("title")}>
      <div className="flex flex-col gap-4" aria-busy={loading}>
        <Field label={t("phone")} hint={t("phoneHint")} optionalLabel={t("optional")} error={phoneInvalid ? t("phoneInvalid") : undefined}>
          {(props) => <input {...props} type="tel" inputMode="tel" className="field" autoComplete="off" placeholder="(62) 99999-0000" value={phone} onChange={(event) => setPhone(event.target.value)} />}
        </Field>
        <Field label={t("messageLabel")}>
          {(props) => <textarea {...props} className="field min-h-[160px] font-mono text-[13px]" value={loading ? t("loading") : message} readOnly={loading} onChange={(event) => setMessage(event.target.value)} />}
        </Field>
        <p className="text-[13px] text-text-3">{t("note")}</p>
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>{t("close")}</Button>
          <Button variant="secondary" onClick={() => void copy()} disabled={!ready}><Copy size={16} aria-hidden /> {t("copy")}</Button>
          {ready ? (
            <a href={whatsappUrl(number, message)} target="_blank" rel="noopener noreferrer" className="btn btn-accent" onClick={() => onClose()}>
              <MessageCircle size={16} aria-hidden /> {t("open")}
            </a>
          ) : (
            <Button variant="accent" disabled><MessageCircle size={16} aria-hidden /> {t("open")}</Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
