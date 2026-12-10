"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ApiError, pixAccount as pixAccountApi, type PixAccount } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/i18n-helpers";
import { useApiErrorText } from "@/lib/use-api-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

/**
 * Settings card: the company's own Woovi account, where the Pix charges of the notes are paid.
 * The App ID is sent once and never shown again (only its last characters).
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
  const [appId, setAppId] = useState("");
  const [busy, setBusy] = useState(false);
  const allowed = can("settings.manage");

  const load = useCallback((isCancelled: () => boolean = () => false) => {
    pixAccountApi.get()
      .then((value) => { if (!isCancelled()) setAccount(value); })
      .catch((cause: unknown) => { if (!isCancelled() && cause instanceof ApiError && cause.status === 403) setHidden(true); });
  }, []);
  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    load(() => cancelled);
    return () => { cancelled = true; };
  }, [allowed, load]);

  if (!allowed || hidden) return null;

  async function save() {
    if (busy || appId.trim().length < 20) return;
    setBusy(true);
    try {
      const saved = await pixAccountApi.connect(appId.trim());
      setAccount(saved); setEditing(false); setAppId("");
      if (saved.webhookReady) toast.success(t("connected"));
      else toast.error(t("webhookFailed"));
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
  return (
    <section aria-labelledby="pix-account-title" className="dash-in flex flex-col gap-4 rounded-[12px] border border-border p-5">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="pix-account-title" className="text-[14px] font-medium text-text">{t("title")}</h2>
          {account && <Badge variant={connected ? (account.webhookReady ? "accent" : "warn") : "gray"}>{connected ? (account.webhookReady ? t("on") : t("pending")) : t("off")}</Badge>}
          {account && <Badge variant="gray">{account.environment === "live" ? t("live") : t("test")}</Badge>}
        </div>
        <p className="text-[13px] text-text-3">{t("description")}</p>
        {connected && (
          <p className="text-[12.5px] text-text-4">
            {t("connectedInfo", { hint: account.appIdHint ?? "••••", date: account.updatedAt ? formatDate(account.updatedAt, locale) : "" })}
          </p>
        )}
        {connected && !account.webhookReady && <p role="alert" className="banner banner-warn">{t("webhookFailed")}</p>}
      </div>

      {(editing || (account && !connected)) && (
        <div className="flex flex-col gap-2">
          <label htmlFor="pix-app-id" className="text-[13px] text-text-2">{t("appIdLabel")}</label>
          <input
            id="pix-app-id"
            className="field font-mono text-[13px]"
            autoComplete="off"
            spellCheck={false}
            value={appId}
            onChange={(event) => setAppId(event.target.value)}
            placeholder={t("appIdPlaceholder")}
          />
          <p className="text-[12.5px] text-text-4">{account?.environment === "live" ? t("appIdHintLive") : t("appIdHintTest")}</p>
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} disabled={appId.trim().length < 20} onClick={() => void save()}>{t("save")}</Button>
            {editing && <Button variant="ghost" disabled={busy} onClick={() => { setEditing(false); setAppId(""); }}>{t("cancel")}</Button>}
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
