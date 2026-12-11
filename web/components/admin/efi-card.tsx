"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import { platformAdmin, type EfiCheckResult, type PaymentSettingsBody, type PlatformPaymentSettings } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

/** Efí's .p12 is a few KB; anything this big is not one. */
const MAX_CERTIFICATE_BYTES = 25_000;

function toBase64(buffer: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/**
 * Admin → Cobrança → Efí: the Pix API of the platform's Efí account (mTLS with the .p12 Efí
 * issues). Credentials go in and never come back. "Quem cobra o Pix" picks Woovi or Efí for
 * the "Pix" option of the checkout; the monthly plan on Pix needs Pix Automático (Woovi only).
 */
export function EfiCard({ settings, onSettings }: { settings: PlatformPaymentSettings; onSettings: (next: PlatformPaymentSettings) => void }) {
  const t = useTranslations("PaymentSettings.efi");
  const apiError = useApiErrorText();
  const [enabled, setEnabled] = useState(settings.efi.enabled);
  const [sandbox, setSandbox] = useState(settings.efi.sandbox);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [certificate, setCertificate] = useState<{ name: string; base64: string } | null>(null);
  const [pixKey, setPixKey] = useState(settings.efi.pixKey ?? "");
  const [provider, setProvider] = useState(settings.pixProvider);
  const [busy, setBusy] = useState<null | "save" | "check" | "provision">(null);
  const [check, setCheck] = useState<EfiCheckResult | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function pickCertificate(file: File | undefined) {
    setMessage(null);
    if (!file) { setCertificate(null); return; }
    if (file.size > MAX_CERTIFICATE_BYTES) { setMessage({ kind: "error", text: t("certificateTooBig") }); return; }
    setCertificate({ name: file.name, base64: toBase64(await file.arrayBuffer()) });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save"); setMessage(null);
    const body: PaymentSettingsBody = { efiEnabled: enabled, efiSandbox: sandbox, efiPixKey: pixKey.trim(), pixProvider: provider };
    if (clientId.trim()) body.efiClientId = clientId.trim();
    if (clientSecret.trim()) body.efiClientSecret = clientSecret.trim();
    if (certificate) body.efiCertificate = certificate.base64;
    try {
      const next = await platformAdmin.savePaymentSettings(body);
      onSettings(next);
      setClientId(""); setClientSecret(""); setCertificate(null); setPixKey(next.efi.pixKey ?? "");
      setMessage({ kind: "ok", text: next.efi.enabled && !next.efi.ready ? t("savedIncomplete") : next.pixProvider === "efi" && !next.efi.ready ? t("savedProviderNotReady") : t("saved") });
    } catch (cause) {
      setMessage({ kind: "error", text: apiError(cause, t("saveError")) });
    } finally {
      setBusy(null);
    }
  }

  async function run(kind: "check" | "provision") {
    setBusy(kind); setMessage(null);
    try {
      const result = kind === "check" ? await platformAdmin.checkEfi() : await platformAdmin.provisionEfi();
      setCheck(result);
      if (kind === "provision") onSettings(await platformAdmin.paymentSettings());
    } catch (cause) {
      setMessage({ kind: "error", text: apiError(cause, t("webhookError")) });
    } finally {
      setBusy(null);
    }
  }

  const efi = settings.efi;
  return (
    <Card className="flex flex-col gap-5 p-5" data-testid="efi-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-semibold text-text">{t("title")}</h2>
          <p className="text-sm text-text-3">{t("description")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {efi.ready && <Badge variant="info">{efi.sandbox ? t("sandbox") : t("production")}</Badge>}
          <Badge variant={efi.ready ? "accent" : "gray"}>{efi.ready ? t("live") : t("off")}</Badge>
        </div>
      </div>
      {message && <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "banner banner-danger" : "banner banner-info"}>{message.text}</p>}

      <form noValidate onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
        <Toggle checked={enabled} onChange={setEnabled} label={t("enabled")} />
        <Toggle checked={sandbox} onChange={setSandbox} label={t("sandboxToggle")} description={t("sandboxHint")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("clientId")} hint={efi.clientId.saved ? t("savedEndsWith", { last4: efi.clientId.last4 ?? "" }) : t("notSaved")}>
            {(control) => <Input {...control} autoComplete="off" spellCheck={false} maxLength={200} value={clientId} onChange={(event) => setClientId(event.target.value)} />}
          </Field>
          <Field label={t("clientSecret")} hint={efi.clientSecret.saved ? t("savedSecret") : t("notSaved")}>
            {(control) => <Input {...control} type="password" autoComplete="new-password" spellCheck={false} maxLength={200} value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} />}
          </Field>
        </div>
        <Field label={t("certificate")} hint={certificate ? certificate.name : efi.certificate.saved ? t("certificateSaved") : t("certificateHint")}>
          {(control) => <input {...control} type="file" accept=".p12,application/x-pkcs12" className="text-[13px] text-text-2" onChange={(event) => void pickCertificate(event.target.files?.[0])} />}
        </Field>
        <Field label={t("pixKey")} hint={t("pixKeyHint")}>
          {(control) => <Input {...control} autoComplete="off" spellCheck={false} maxLength={77} value={pixKey} onChange={(event) => setPixKey(event.target.value)} />}
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] font-medium text-text-2">{t("provider")}</legend>
          {(["woovi", "efi"] as const).map((value) => (
            <label key={value} className="flex items-center gap-2 text-[13.5px] text-text">
              <input type="radio" name="pix-provider" value={value} checked={provider === value} onChange={() => setProvider(value)} />
              {t(value === "woovi" ? "providerWoovi" : "providerEfi")}
            </label>
          ))}
          <p className="text-sm text-text-3">{t("providerHint")}</p>
        </fieldset>
        <div className="flex justify-end">
          <Button type="submit" loading={busy === "save"}>{t("save")}</Button>
        </div>
      </form>

      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <div>
          <h3 className="text-[14px] font-medium text-text">{t("webhookTitle")}</h3>
          <p className="text-sm text-text-3">{t("webhookDescription")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy === "check"} disabled={busy !== null} onClick={() => void run("check")}>{t("check")}</Button>
          <Button loading={busy === "provision"} disabled={busy !== null} onClick={() => void run("provision")}>{t("provision")}</Button>
        </div>
        {check && (
          <div className="flex flex-col gap-1.5 rounded-md border border-border p-4 text-[13.5px]" data-testid="efi-check">
            <p className="break-all text-text-3">{check.url}</p>
            {check.ready ? <p className="text-accent">{t("webhookReady")}</p> : check.registeredElsewhere ? <p className="text-text-2">{t("webhookElsewhere")}</p> : <p className="text-text-2">{t("webhookMissing")}</p>}
          </div>
        )}
      </div>
    </Card>
  );
}
