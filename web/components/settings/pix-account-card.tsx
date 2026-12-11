"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ApiError, pixAccount as pixAccountApi, type PixAccount, type PixProvider } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/i18n-helpers";
import { useApiErrorText } from "@/lib/use-api-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

/** Efí's .p12 is a few KB; anything this big is not one. */
const MAX_CERTIFICATE_BYTES = 25_000;

function toBase64(buffer: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/**
 * Settings card: the company's own Woovi or Efí account, where the Pix charges of the notes are
 * paid. Credentials are sent once and never shown again (only the last characters of the id).
 */
export function PixAccountCard() {
  const t = useTranslations("PixAccount");
  const locale = useLocale();
  const { can } = useAuth();
  const toast = useToast();
  const apiError = useApiErrorText();
  const [account, setAccount] = useState<PixAccount | null>(null);
  const [hidden, setHidden] = useState(false);
  const [editing, setEditing] = useState(false);
  const [provider, setProvider] = useState<PixProvider>("woovi");
  const [appId, setAppId] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [certificate, setCertificate] = useState<{ name: string; base64: string } | null>(null);
  const [pixKey, setPixKey] = useState("");
  const [busy, setBusy] = useState(false);
  const allowed = can("settings.manage");

  const load = useCallback((isCancelled: () => boolean = () => false) => {
    pixAccountApi.get()
      .then((value) => {
        if (isCancelled()) return;
        setAccount(value);
        if (value.provider) setProvider(value.provider);
      })
      .catch((cause: unknown) => { if (!isCancelled() && cause instanceof ApiError && cause.status === 403) setHidden(true); });
  }, []);
  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    load(() => cancelled);
    return () => { cancelled = true; };
  }, [allowed, load]);

  if (!allowed || hidden) return null;

  function reset() {
    setEditing(false); setAppId(""); setClientId(""); setClientSecret(""); setCertificate(null); setPixKey("");
  }

  async function pickCertificate(file: File | undefined) {
    if (!file) { setCertificate(null); return; }
    if (file.size > MAX_CERTIFICATE_BYTES) { setCertificate(null); toast.error(t("certificateTooBig")); return; }
    setCertificate({ name: file.name, base64: toBase64(await file.arrayBuffer()) });
  }

  const efiReady = clientId.trim() !== "" && clientSecret.trim() !== "" && certificate !== null && pixKey.trim() !== "";
  const canSave = provider === "efi" ? efiReady : appId.trim().length >= 20;

  async function save() {
    if (busy || !canSave) return;
    setBusy(true);
    try {
      const saved = provider === "efi"
        ? await pixAccountApi.connectEfi({ clientId: clientId.trim(), clientSecret: clientSecret.trim(), certificate: certificate!.base64, pixKey: pixKey.trim() })
        : await pixAccountApi.connect(appId.trim());
      setAccount(saved); reset();
      if (saved.webhookReady) toast.success(provider === "efi" ? t("connectedEfi") : t("connected"));
      else toast.error(provider === "efi" ? t("webhookFailedEfi") : t("webhookFailed"));
    } catch (cause) {
      toast.error(apiError(cause, t("failed")));
    } finally { setBusy(false); }
  }

  async function disconnect() {
    if (busy) return;
    setBusy(true);
    try { await pixAccountApi.disconnect(); toast.success(t("disconnected")); load(); }
    catch (cause) { toast.error(apiError(cause, t("failed"))); }
    finally { setBusy(false); }
  }

  const connected = account?.connected === true;
  const connectedEfi = connected && account.provider === "efi";
  const date = account?.updatedAt ? formatDate(account.updatedAt, locale) : "";
  const live = account?.environment === "live";
  return (
    <section aria-labelledby="pix-account-title" className="dash-in flex flex-col gap-4 rounded-[12px] border border-border p-5">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="pix-account-title" className="text-[14px] font-medium text-text">{t("title")}</h2>
          {account && <Badge variant={connected ? (account.webhookReady ? "accent" : "warn") : "gray"}>{connected ? (account.webhookReady ? t("on") : t("pending")) : t("off")}</Badge>}
          {account && <Badge variant="gray">{live ? t("live") : t("test")}</Badge>}
        </div>
        <p className="text-[13px] text-text-3">{t("description")}</p>
        {connected && (
          <p className="text-[12.5px] text-text-4">
            {connectedEfi
              ? t("connectedInfoEfi", { hint: account.appIdHint ?? "••••", key: account.pixKey ?? "", date })
              : t("connectedInfo", { hint: account.appIdHint ?? "••••", date })}
          </p>
        )}
        {connected && !account.webhookReady && <p role="alert" className="banner banner-warn">{connectedEfi ? t("webhookFailedEfi") : t("webhookFailed")}</p>}
      </div>

      {(editing || (account && !connected)) && (
        <div className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-[13px] text-text-2">{t("providerLabel")}</legend>
            <div className="flex flex-wrap gap-4">
              {(["woovi", "efi"] as const).map((value) => (
                <label key={value} className="flex items-center gap-2 text-[13px] text-text">
                  <input type="radio" name="pix-account-provider" value={value} checked={provider === value} onChange={() => setProvider(value)} />
                  {value === "efi" ? t("providerEfi") : t("providerWoovi")}
                </label>
              ))}
            </div>
          </fieldset>

          {provider === "woovi" ? (
            <div className="flex flex-col gap-2">
              <label htmlFor="pix-app-id" className="text-[13px] text-text-2">{t("appIdLabel")}</label>
              <input id="pix-app-id" className="field font-mono text-[13px]" autoComplete="off" spellCheck={false} value={appId} onChange={(event) => setAppId(event.target.value)} placeholder={t("appIdPlaceholder")} />
              <p className="text-[12.5px] text-text-4">{live ? t("appIdHintLive") : t("appIdHintTest")}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <label htmlFor="pix-efi-client-id" className="text-[13px] text-text-2">{t("efiClientId")}</label>
              <input id="pix-efi-client-id" className="field font-mono text-[13px]" autoComplete="off" spellCheck={false} value={clientId} onChange={(event) => setClientId(event.target.value)} />
              <label htmlFor="pix-efi-client-secret" className="text-[13px] text-text-2">{t("efiClientSecret")}</label>
              <input id="pix-efi-client-secret" type="password" className="field font-mono text-[13px]" autoComplete="new-password" spellCheck={false} value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} />
              <label htmlFor="pix-efi-certificate" className="text-[13px] text-text-2">{t("efiCertificate")}</label>
              <input id="pix-efi-certificate" type="file" accept=".p12,application/x-pkcs12" className="text-[13px] text-text-2" onChange={(event) => void pickCertificate(event.target.files?.[0])} />
              {certificate && <p className="text-[12.5px] text-text-4">{t("efiCertificatePicked", { name: certificate.name })}</p>}
              <label htmlFor="pix-efi-key" className="text-[13px] text-text-2">{t("efiPixKey")}</label>
              <input id="pix-efi-key" className="field text-[13px]" autoComplete="off" spellCheck={false} value={pixKey} onChange={(event) => setPixKey(event.target.value)} placeholder={t("efiPixKeyPlaceholder")} />
              <p className="text-[12.5px] text-text-4">{live ? t("efiHintLive") : t("efiHintTest")}</p>
            </div>
          )}

          {connected && <p className="text-[12.5px] text-text-4">{t("switchWarning")}</p>}
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} disabled={!canSave} onClick={() => void save()}>{t("save")}</Button>
            {editing && <Button variant="ghost" disabled={busy} onClick={reset}>{t("cancel")}</Button>}
          </div>
        </div>
      )}

      {connected && !editing && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setEditing(true)}>{account.webhookReady ? t("replace") : t("retry")}</Button>
          <Button variant="ghost" loading={busy} onClick={() => void disconnect()}>{t("disconnect")}</Button>
        </div>
      )}
    </section>
  );
}
