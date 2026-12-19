"use client";

import { useRef, useState } from "react";
import { Eye, EyeOff, FileKey, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { certificates, type CertificateIdentity } from "@/lib/api";
import { useApiErrorText } from "@/lib/use-api-error";
import { friendlyCertificateError, MAX_CERTIFICATE_BYTES } from "@/components/dashboard/certificate-errors";

/**
 * Reads the CNPJ and legal name from the company's A1 certificate to start the registration.
 * Not a <form>: it sits inside the company wizard's form. Nothing is saved by the API; the file and
 * the password stay in this tab's memory so the last step can send the same certificate.
 */
export function CertificatePrefill({ onRead, disabled }: { onRead: (identity: CertificateIdentity, file: File, password: string) => void; disabled?: boolean }) {
  const t = useTranslations("CompanyForm");
  const td = useTranslations("CompanyDetail");
  const apiError = useApiErrorText();
  const fileInput = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = (next: File | null) => {
    setError(null);
    if (next && (next.size > MAX_CERTIFICATE_BYTES || !/\.(p12|pfx)$/i.test(next.name))) {
      setFile(null);
      setError(td("certificateInvalid"));
      return;
    }
    setFile(next);
  };

  async function read() {
    if (inFlight.current) return;
    if (!file || !password) { setError(td("certificateRequired")); return; }
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("password", password);
      const identity = await certificates.inspect(body);
      onRead(identity, file, password);
      setOpen(false); setPassword(""); setFile(null);
    } catch (cause) {
      setError(friendlyCertificateError(cause, td as unknown as (key: string) => string, apiError));
    } finally {
      inFlight.current = false; setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="sm:col-span-2 -mt-1">
        <Button variant="ghost" onClick={() => setOpen(true)} disabled={disabled}><FileKey size={15} aria-hidden />{t("fromCertificate.open")}</Button>
      </div>
    );
  }

  return (
    <div className="sm:col-span-2 flex flex-col gap-3 rounded-[12px] border border-border bg-surface p-4" aria-busy={busy}>
      <div>
        <p className="text-[14px] font-medium text-text">{t("fromCertificate.title")}</p>
        <p className="mt-0.5 text-[12.5px] text-text-3">{t("fromCertificate.intro")}</p>
      </div>
      <div className={`flex items-center gap-3 rounded-[10px] border border-dashed p-3 ${file ? "border-accent-border bg-accent-surface" : "border-border-strong bg-bg"}`}>
        <span aria-hidden className={file ? "text-accent" : "text-text-3"}>{file ? <ShieldCheck size={17} /> : <FileKey size={17} />}</span>
        <p className="min-w-0 flex-1 truncate text-[13.5px] text-text">{file ? file.name : td("certificateHint")}</p>
        <Button variant="ghost" onClick={() => fileInput.current?.click()} disabled={busy}>{file ? td("changeFile") : td("chooseFile")}</Button>
        <input ref={fileInput} type="file" accept=".p12,.pfx" className="sr-only" tabIndex={-1} aria-label={td("file")} onChange={(event) => pick(event.target.files?.[0] ?? null)} />
      </div>
      <Field label={td("password")} required>
        {(props) => (
          <div className="relative">
            {/* Enter reads the certificate instead of submitting the wizard step. */}
            <input {...props} type={reveal ? "text" : "password"} autoComplete="off" spellCheck={false} disabled={busy} className="field pr-11" value={password} onChange={(event) => setPassword(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void read(); } }} />
            <button type="button" onClick={() => setReveal((v) => !v)} aria-label={reveal ? td("hidePassword") : td("showPassword")} aria-pressed={reveal} className="absolute inset-y-0 right-1 flex w-10 cursor-pointer items-center justify-center rounded-lg text-text-4 transition-colors hover:text-text">
              {reveal ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
            </button>
          </div>
        )}
      </Field>
      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => { setOpen(false); setError(null); setPassword(""); }} disabled={busy}>{t("fromCertificate.close")}</Button>
        <Button variant="accent" onClick={() => void read()} loading={busy}>{t("fromCertificate.read")}</Button>
      </div>
    </div>
  );
}
