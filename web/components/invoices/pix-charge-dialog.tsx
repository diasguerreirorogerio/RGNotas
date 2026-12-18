"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import QRCode from "qrcode";
import { Check, Copy, MessageCircle, RefreshCw } from "lucide-react";
import { ApiError, pixAccount, pixCharges, receivables, type PixCharge } from "@/lib/api";
import { formatDate } from "@/lib/i18n-helpers";
import { formatBrl } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";
import { whatsappUrl } from "@/lib/whatsapp";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

export const DUE_DAY_OPTIONS = [1, 3, 5, 7, 10, 15, 30];

/** "1.234,56" / "1234.56" / "R$ 12" → cents; null when empty or not a positive amount. */
export function parseAmountCents(value: string): number | null {
  const clean = value.replace(/[R$\s]/g, "");
  if (!clean) return null;
  const normalized = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return cents > 0 ? cents : null;
}

interface PixChargeDialogProps {
  invoiceId: string;
  /** "NF-e 77", "NFS-e 12"... */
  noteLabel: string;
  /** What the note is worth, in cents: the default amount and the maximum. */
  totalCents: number | null;
  customerName?: string | null;
  customerEmail?: string | null;
  open: boolean;
  onClose: () => void;
}

/**
 * "Cobrar com Pix": a charge in the company's own Woovi account for the note, shown as QR Code
 * and copia e cola, sent by e-mail or WhatsApp, and marked paid when the customer pays.
 */
export function PixChargeDialog({ invoiceId, noteLabel, totalCents, customerName, customerEmail, open, onClose }: PixChargeDialogProps) {
  const t = useTranslations("PixCharge");
  const locale = useLocale();
  const toast = useToast();
  const apiError = useApiErrorText();
  const [charge, setCharge] = useState<PixCharge | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accountMissing, setAccountMissing] = useState(false);
  const [amount, setAmount] = useState("");
  const [dueDays, setDueDays] = useState(3);
  const [sendEmail, setSendEmail] = useState(Boolean(customerEmail));
  const [email, setEmail] = useState(customerEmail ?? "");
  const [remind, setRemind] = useState(false);
  const [qrImage, setQrImage] = useState<{ code: string; url: string } | null>(null);
  const [efi, setEfi] = useState(false);
  const [boleto, setBoleto] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    pixCharges.get(invoiceId, true)
      .then((value) => { if (active) setCharge(value?.status === "cancelled" ? null : value); })
      .catch((cause: unknown) => { if (active) setError(apiError(cause, t("loadFailed"))); })
      .finally(() => { if (active) setLoading(false); });
    // Only an Efí account makes boletos; without it the option stays hidden.
    pixAccount.get()
      .then((account) => { if (active) setEfi(account.connected && account.provider === "efi"); })
      .catch(() => undefined);
    return () => { active = false; };
    // Asked once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, invoiceId]);

  const brCode = charge?.status === "open" ? charge.pix?.brCode ?? null : null;
  useEffect(() => {
    if (!brCode) return;
    let active = true;
    QRCode.toDataURL(brCode, { margin: 1, width: 448, errorCorrectionLevel: "M" })
      .then((url) => { if (active) setQrImage({ code: brCode, url }); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [brCode]);
  const qr = brCode && qrImage?.code === brCode ? qrImage.url : null;

  const amountCents = amount.trim() ? parseAmountCents(amount) : totalCents;
  const amountInvalid = amount.trim() !== "" && (amountCents === null || (totalCents !== null && amountCents > totalCents));
  const emailInvalid = sendEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  async function create(withPix = true) {
    if (busy || amountInvalid || (withPix && emailInvalid)) return;
    setBusy(true); setError(null); setAccountMissing(false);
    try {
      const base = {
        dueDays,
        ...(amount.trim() && amountCents ? { amountCents } : {}),
        ...(remind ? { remind: true } : {}),
      };
      if (!withPix) {
        const result = await receivables.create(invoiceId, base);
        setCharge(result.charge);
        toast.success(t("registered"));
        return;
      }
      const result = await pixCharges.create(invoiceId, {
        ...base,
        ...(sendEmail ? { email: email.trim() } : {}),
        ...(efi && boleto ? { boleto: true } : {}),
      });
      setCharge(result.charge);
      toast.success(result.emailQueued ? t("createdAndSent") : t("created"));
    } catch (cause) {
      if (cause instanceof ApiError && /pix_account_missing/i.test(cause.code ?? "")) setAccountMissing(true);
      else setError(apiError(cause, t("failed")));
    } finally { setBusy(false); }
  }

  async function refresh() {
    if (busy) return;
    setBusy(true);
    try {
      const value = await pixCharges.get(invoiceId, true);
      setCharge(value);
      if (value?.status === "paid") toast.success(t("paidToast"));
    } catch (cause) { toast.error(apiError(cause, t("loadFailed"))); }
    finally { setBusy(false); }
  }

  async function markPaid() {
    if (busy || !charge) return;
    setBusy(true);
    try { setCharge(await receivables.markPaid(charge.id)); toast.success(t("markedPaid")); }
    catch (cause) { toast.error(apiError(cause, t("failed"))); void refresh(); }
    finally { setBusy(false); }
  }

  async function cancel() {
    if (busy) return;
    setBusy(true);
    try { await pixCharges.cancel(invoiceId); setCharge(null); toast.success(t("cancelled")); }
    catch (cause) {
      toast.error(apiError(cause, t("failed")));
      void refresh();
    } finally { setBusy(false); }
  }

  async function copyBarcode() {
    const barcode = charge?.billet?.barcode;
    if (!barcode) return;
    try { await navigator.clipboard.writeText(barcode); toast.success(t("barcodeCopied")); }
    catch { toast.error(t("copyFailed")); }
  }

  async function copy() {
    if (!brCode) return;
    try { await navigator.clipboard.writeText(brCode); toast.success(t("copied")); }
    catch { toast.error(t("copyFailed")); }
  }

  const name = customerName?.trim().split(/\s+/)[0];
  const whatsappMessage = charge?.pix
    ? t("whatsappMessage", {
        greeting: name ? t("greetingName", { name }) : t("greeting"),
        note: noteLabel,
        amount: formatBrl(charge.amountCents, locale),
        due: formatDate(`${charge.dueDate}T12:00:00`, locale),
        link: charge.pix.paymentLink ?? "",
        code: charge.pix.brCode,
      })
    : "";

  return (
    <Modal open={open} onClose={onClose} title={t("title", { note: noteLabel })}>
      <div className="flex flex-col gap-4" aria-busy={loading || busy}>
        {loading && <p className="text-[13px] text-text-3">{t("loading")}</p>}

        {!loading && charge && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={charge.status === "paid" ? "accent" : charge.status === "open" ? "warn" : "gray"}>{t(`status.${charge.status}`)}</Badge>
              <span className="text-[14px] font-medium text-text">{formatBrl(charge.amountCents, locale)}</span>
              <span className="text-[13px] text-text-3">{t("due", { date: formatDate(`${charge.dueDate}T12:00:00`, locale) })}</span>
            </div>
            {charge.status === "paid" && (
              <p className="banner banner-ok">{t(charge.paidVia === "manual" ? "paidManualInfo" : charge.paidVia === "boleto" ? "paidBoletoInfo" : "paidInfo", { date: charge.paidAt ? formatDate(charge.paidAt, locale) : "" })}</p>
            )}
            {charge.status === "open" && !charge.pix && !charge.billet && <p className="text-[13px] text-text-3">{t("noPixInfo")}</p>}
            {charge.status === "open" && charge.billet && (
              <>
                <Field label={t("barcode")}>
                  {(props) => <textarea {...props} readOnly className="field min-h-[64px] break-all font-mono text-[12px]" value={charge.billet!.barcode} />}
                </Field>
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="secondary" onClick={() => void copyBarcode()}><Copy size={15} aria-hidden /> {t("copyBarcode")}</Button>
                  {charge.billet.link && <a href={charge.billet.link} target="_blank" rel="noopener noreferrer" className="text-[13px] text-accent underline-offset-2 hover:underline">{t("billetLink")}</a>}
                  {charge.billet.pdfUrl && <a href={charge.billet.pdfUrl} target="_blank" rel="noopener noreferrer" className="text-[13px] text-accent underline-offset-2 hover:underline">{t("billetPdf")}</a>}
                </div>
                {charge.pix && <p className="text-[13px] text-text-3">{t("boletoPixHint")}</p>}
              </>
            )}
            {charge.status === "open" && charge.remind && <p className="text-[12.5px] text-text-4">{t("remindOn")}</p>}
            {charge.status === "open" && (charge.pix || charge.billet) && (
              <>
                {qr && (
                  // eslint-disable-next-line @next/next/no-img-element -- a data: URL made here
                  <img src={qr} alt={t("qrAlt")} width={224} height={224} className="h-44 w-44 self-center rounded-[8px] bg-white p-2" />
                )}
                {charge.pix && (
                  <Field label={t("copyPaste")}>
                    {(props) => <textarea {...props} readOnly className="field min-h-[88px] break-all font-mono text-[12px]" value={charge.pix!.brCode} />}
                  </Field>
                )}
                {charge.pix?.paymentLink && !charge.billet && (
                  <a href={charge.pix.paymentLink} target="_blank" rel="noopener noreferrer" className="text-[13px] text-accent underline-offset-2 hover:underline">{t("paymentLink")}</a>
                )}
                <p className="text-[12.5px] text-text-4">{t("autoPaid")}</p>
              </>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {charge.status === "open" && <Button variant="ghost" disabled={busy} onClick={() => void cancel()}>{t("cancel")}</Button>}
              {charge.status === "open" && <Button variant="secondary" disabled={busy} onClick={() => void markPaid()}><Check size={15} aria-hidden /> {t("markPaid")}</Button>}
              {charge.status === "open" && (charge.pix || charge.billet) && <Button variant="secondary" loading={busy} onClick={() => void refresh()}><RefreshCw size={15} aria-hidden /> {t("refresh")}</Button>}
              {charge.status === "open" && charge.pix && <Button variant="secondary" onClick={() => void copy()}><Copy size={15} aria-hidden /> {t("copy")}</Button>}
              {charge.status === "open" && charge.pix && (
                <a href={whatsappUrl(null, whatsappMessage)} target="_blank" rel="noopener noreferrer" className="btn btn-accent">
                  <MessageCircle size={16} aria-hidden /> {t("whatsapp")}
                </a>
              )}
              {charge.status !== "open" && <Button variant="secondary" onClick={() => setCharge(null)}>{t("newCharge")}</Button>}
            </div>
          </div>
        )}

        {!loading && !charge && (
          <div className="flex flex-col gap-3">
            <p className="text-[13px] text-text-3">{t("intro")}</p>
            <Field label={t("amount")} hint={totalCents !== null ? t("amountHint", { total: formatBrl(totalCents, locale) }) : undefined} error={amountInvalid ? t("amountInvalid") : undefined}>
              {(props) => <input {...props} className="field" inputMode="decimal" placeholder={totalCents !== null ? formatBrl(totalCents, locale) : ""} value={amount} onChange={(event) => setAmount(event.target.value)} />}
            </Field>
            <Field label={t("dueDays")}>
              {(props) => (
                <select {...props} className="field" value={dueDays} onChange={(event) => setDueDays(Number(event.target.value))}>
                  {DUE_DAY_OPTIONS.map((days) => <option key={days} value={days}>{t("dueDaysOption", { count: days })}</option>)}
                </select>
              )}
            </Field>
            <label className="flex items-center gap-2 text-[13px] text-text-2">
              <input type="checkbox" checked={sendEmail} onChange={(event) => setSendEmail(event.target.checked)} />
              {t("sendEmail")}
            </label>
            {sendEmail && (
              <Field label={t("email")} error={emailInvalid ? t("emailInvalid") : undefined}>
                {(props) => <input {...props} type="email" className="field" value={email} onChange={(event) => setEmail(event.target.value)} />}
              </Field>
            )}
            <label className="flex items-center gap-2 text-[13px] text-text-2">
              <input type="checkbox" checked={remind} disabled={!customerEmail && !(sendEmail && email.trim())} onChange={(event) => setRemind(event.target.checked)} />
              {t("remind")}
            </label>
            {!customerEmail && !(sendEmail && email.trim()) && <p className="-mt-2 text-[12px] text-text-4">{t("remindNeedsEmail")}</p>}
            {efi && (
              <>
                <label className="flex items-center gap-2 text-[13px] text-text-2">
                  <input type="checkbox" checked={boleto} onChange={(event) => setBoleto(event.target.checked)} />
                  {t("boleto")}
                </label>
                {boleto && <p className="-mt-2 text-[12px] text-text-4">{t("boletoHint")}</p>}
              </>
            )}
            {accountMissing && (
              <p role="alert" className="banner banner-warn">
                {t("accountMissing")} <Link href="/app/settings" className="underline">{t("accountMissingLink")}</Link>
              </p>
            )}
            {error && <p role="alert" className="banner banner-danger">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>{t("close")}</Button>
              {!(efi && boleto) && <Button variant="secondary" disabled={busy || amountInvalid || amountCents === null} onClick={() => void create(false)}>{t("registerWithoutPix")}</Button>}
              <Button variant="accent" loading={busy} disabled={amountInvalid || emailInvalid || amountCents === null} onClick={() => void create()}>{t("create")}</Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
