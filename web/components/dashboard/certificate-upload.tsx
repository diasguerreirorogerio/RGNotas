"use client";

import { useRef, useState } from "react";
import { Eye, EyeOff, FileKey, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { certificates } from "@/lib/api";
import { friendlyCertificateError, MAX_CERTIFICATE_BYTES as MAX_BYTES } from "@/components/dashboard/certificate-errors";
import { useApiErrorText } from "@/lib/use-api-error";
import type { Certificate } from "@/lib/types";

/** Uploads a PKCS#12 (.p12/.pfx) certificate for a company. `initialFile`/`initialPassword` come from a certificate already read in the same flow (kept only in memory). */
export function CertificateUpload({ companyId, onUploaded, initialFile, initialPassword }: { companyId: string; onUploaded: (certificate: Certificate) => void; initialFile?: File; initialPassword?: string }) {
  const t = useTranslations("CompanyDetail");
  const apiError = useApiErrorText();
  const fileInput = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const [file, setFile] = useState<File | null>(initialFile ?? null);
  const [password, setPassword] = useState(initialPassword ?? "");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const pick = (next: File | null) => {
    setError(null);
    if (next && (next.size > MAX_BYTES || !/\.(p12|pfx)$/i.test(next.name))) {
      setFile(null);
      setError(t("certificateInvalid"));
      return;
    }
    setFile(next);
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (inFlight.current) return;
    if (!file || !password) { setError(t("certificateRequired")); return; }
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("password", password);
      onUploaded(await certificates.create(companyId, body));
    } catch (cause) {
      setError(friendlyCertificateError(cause, t as unknown as (key: string) => string, apiError));
    } finally {
      inFlight.current = false; setBusy(false); setPassword("");
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" aria-busy={busy}>
      <div
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); pick(event.dataTransfer.files?.[0] ?? null); }}
        className={`flex items-center gap-3.5 rounded-[12px] border border-dashed p-4 transition-colors ${dragging ? "border-accent bg-accent-surface" : file ? "border-accent-border bg-accent-surface" : "border-border-strong bg-bg"}`}
      >
        <span aria-hidden className={`flex h-10 w-10 flex-none items-center justify-center rounded-[10px] border ${file ? "border-accent-border text-accent" : "border-border-strong text-text-3"}`}>
          {file ? <ShieldCheck size={18} /> : <FileKey size={18} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] text-text">{file ? file.name : t("dropTitle")}</p>
          <p className="text-[12.5px] text-text-4">{file ? `${(file.size / 1024).toFixed(1)} KiB` : t("certificateHint")}</p>
        </div>
        <Button variant="ghost" onClick={() => fileInput.current?.click()} disabled={busy}>{file ? t("changeFile") : t("chooseFile")}</Button>
        <input ref={fileInput} type="file" accept=".p12,.pfx" className="sr-only" tabIndex={-1} aria-label={t("file")} onChange={(event) => pick(event.target.files?.[0] ?? null)} />
      </div>

      <Field label={t("password")} required>
        {(props) => (
          <div className="relative">
            <input {...props} type={reveal ? "text" : "password"} autoComplete="off" spellCheck={false} disabled={busy} required className="field pr-11" value={password} onChange={(event) => setPassword(event.target.value)} />
            <button type="button" onClick={() => setReveal((v) => !v)} aria-label={reveal ? t("hidePassword") : t("showPassword")} aria-pressed={reveal} className="absolute inset-y-0 right-1 flex w-10 cursor-pointer items-center justify-center rounded-lg text-text-4 transition-colors hover:text-text">
              {reveal ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
            </button>
          </div>
        )}
      </Field>

      <p className="field-hint">{t("certificateMatch")}</p>
      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      <Button type="submit" variant="accent" loading={busy} className="w-full sm:w-auto sm:self-end">{t("upload")}</Button>
    </form>
  );
}
