"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Toggle } from "@/components/ui/toggle";
import { formatDate } from "@/lib/i18n-helpers";
import { formatBrl, platformAdmin, type PaymentSettingsBody, type PlatformPaymentSettings, type SecretSource, type StripeCheckResult, type WooviCheckResult } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";
import { BillingHealthCard } from "@/components/admin/billing-health-card";
import { NoPaymentMethodBanner } from "@/components/admin/no-payment-method-banner";
import { PixKeyCard } from "@/components/admin/pix-key-card";
import { EfiCard } from "@/components/admin/efi-card";
import { RenewalNoticesCard } from "@/components/admin/renewal-notices-card";
import { WelcomeNotesCard } from "@/components/admin/welcome-notes-card";
import { DeploymentModeCard } from "@/components/admin/deployment-mode-card";

/** 32 random URL-safe characters for the Woovi webhook token. */
function randomToken(): string {
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, "").slice(0, 32);
}

const WOOVI_EVENT_KEYS: Record<string, string> = {
  "OPENPIX:CHARGE_COMPLETED": "chargeCompleted",
  "OPENPIX:CHARGE_EXPIRED": "chargeExpired",
  "OPENPIX:SUBSCRIPTION_AUTHORIZED": "subscriptionAuthorized",
  "OPENPIX:SUBSCRIPTION_REJECTED": "subscriptionRejected",
  "OPENPIX:SUBSCRIPTION_CANCELLED": "subscriptionCancelled",
};
const eventKey = (event: string) => WOOVI_EVENT_KEYS[event] ?? "other";

function SecretState({ source, last4 }: { source: SecretSource; last4?: string | null }) {
  const t = useTranslations("PaymentSettings.source");
  const end = last4 ? t("endsWith", { last4 }) : "";
  if (source === "panel") return <Badge variant="accent">{t("panel")}{end}</Badge>;
  if (source === "env") return <Badge variant="info">{t("env")}{end}</Badge>;
  return <Badge variant="warn">{t("none")}</Badge>;
}

function Copyable({ value }: { value: string }) {
  const t = useTranslations("PaymentSettings");
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 break-all rounded-md border border-border bg-surface px-2.5 py-1.5 text-[13px]">{value}</code>
      <Button variant="secondary" size="sm" onClick={() => { void navigator.clipboard?.writeText(value); setCopied(true); }}>{copied ? t("copied") : t("copy")}</Button>
    </div>
  );
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2 text-[13.5px]">
      <span aria-hidden className={ok ? "text-accent" : "text-danger"}>{ok ? "✓" : "✗"}</span>
      <span className={ok ? "text-text" : "text-text-2"}>{label}</span>
    </li>
  );
}

export default function AdminBillingPage() {
  const t = useTranslations("PaymentSettings");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [settings, setSettings] = useState<PlatformPaymentSettings | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // Form state: secrets start empty (empty = keep what is saved).
  const [stripeEnabled, setStripeEnabled] = useState(false);
  const [stripeKey, setStripeKey] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [portalId, setPortalId] = useState("");
  const [wooviEnabled, setWooviEnabled] = useState(false);
  const [wooviAppId, setWooviAppId] = useState("");
  const [wooviToken, setWooviToken] = useState("");
  const [busy, setBusy] = useState<null | "stripe" | "woovi" | "check" | "provision" | "remove" | "wooviCheck" | "wooviProvision">(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [check, setCheck] = useState<StripeCheckResult | null>(null);
  const [wooviCheck, setWooviCheck] = useState<WooviCheckResult | null>(null);

  function apply(next: PlatformPaymentSettings) {
    setSettings(next);
    setStripeEnabled(next.stripe.enabled);
    setWooviEnabled(next.woovi.enabled);
    setDisplayName(next.checkoutDisplayName);
    setStripeKey(""); setWebhookSecret(""); setPortalId(""); setWooviAppId(""); setWooviToken("");
  }

  useEffect(() => {
    const controller = new AbortController();
    platformAdmin.paymentSettings(controller.signal).then(apply, () => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, []);

  async function save(kind: "stripe" | "woovi" | "remove", body: PaymentSettingsBody, okText: string) {
    setBusy(kind); setMessage(null);
    try {
      apply(await platformAdmin.savePaymentSettings(body));
      setMessage({ kind: "ok", text: okText });
    } catch (cause) {
      setMessage({ kind: "error", text: apiError(cause, t("errorSave")) });
    } finally {
      setBusy(null);
    }
  }

  function saveStripe(event: React.FormEvent) {
    event.preventDefault();
    const body: PaymentSettingsBody = { stripeEnabled };
    if (stripeKey.trim()) body.stripeSecretKey = stripeKey.trim();
    if (webhookSecret.trim()) body.stripeWebhookSecret = webhookSecret.trim();
    if (portalId.trim()) body.stripePortalConfigurationId = portalId.trim();
    if (displayName.trim() !== settings?.checkoutDisplayName) body.checkoutDisplayName = displayName.trim();
    void save("stripe", body, t("savedStripe"));
  }

  function saveWoovi(event: React.FormEvent) {
    event.preventDefault();
    const body: PaymentSettingsBody = { wooviEnabled };
    if (wooviAppId.trim()) body.wooviAppId = wooviAppId.trim();
    if (wooviToken.trim()) body.wooviWebhookToken = wooviToken.trim();
    void save("woovi", body, t("savedWoovi"));
  }

  async function runStripe(kind: "check" | "provision") {
    setBusy(kind); setMessage(null);
    try {
      const result = kind === "check" ? await platformAdmin.checkStripe() : await platformAdmin.provisionStripe();
      setCheck(result);
      if (kind === "provision") {
        apply(await platformAdmin.paymentSettings());
        setMessage({ kind: "ok", text: t("provisioned") });
      }
    } catch (cause) {
      setMessage({ kind: "error", text: apiError(cause, t("errorStripe")) });
    } finally {
      setBusy(null);
    }
  }

  async function runWoovi(kind: "wooviCheck" | "wooviProvision") {
    setBusy(kind); setMessage(null);
    try {
      const result = kind === "wooviCheck" ? await platformAdmin.checkWoovi() : await platformAdmin.provisionWoovi();
      setWooviCheck(result);
      if (kind === "wooviProvision") {
        apply(await platformAdmin.paymentSettings());
        setMessage(result.ready ? { kind: "ok", text: t("woovi.provisioned") } : { kind: "error", text: t("woovi.partial") });
      }
    } catch (cause) {
      setMessage({ kind: "error", text: apiError(cause, t("woovi.error")) });
    } finally {
      setBusy(null);
    }
  }

  const header = <PageHeader title={t("title")} subtitle={t("subtitle")} />;

  if (loadFailed) return <div className="flex flex-col gap-6">{header}<p role="alert" className="banner banner-danger">{t("errorLoad")}</p></div>;
  if (!settings) return <div className="flex flex-col gap-6" aria-busy="true">{header}<Skeleton className="h-[320px] rounded-[12px]" /><Skeleton className="h-[240px] rounded-[12px]" /></div>;

  const stripeReady = settings.stripe.secretKey.source !== "none";
  const wooviReady = settings.woovi.appId.source !== "none";

  return (
    <div className="flex max-w-[900px] flex-col gap-6">
      {header}

      <NoPaymentMethodBanner refreshKey={settings} />
      {settings.deploymentMode === "self_hosted" && <p role="status" className="banner banner-warn">{t("selfHosted")}</p>}
      {message && <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "banner banner-danger" : "banner banner-info"}>{message.text}</p>}

      <DeploymentModeCard settings={settings} onChanged={apply} />

      <BillingHealthCard stripeEnabled={settings.stripe.enabled} wooviEnabled={settings.woovi.enabled} />

      <Card className="flex flex-col gap-5 p-5">
        <div>
          <h2 className="text-[16px] font-semibold text-text">{t("stripe.title")}</h2>
          <p className="text-sm text-text-3">{t("stripe.description")}</p>
        </div>
        <form noValidate onSubmit={saveStripe} className="flex flex-col gap-4">
          <Toggle checked={stripeEnabled} onChange={setStripeEnabled} label={t("stripe.enabled")} description={t("stripe.enabledHint")} />
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2 text-sm text-text-2">
              {t("stripe.keyState")} <SecretState source={settings.stripe.secretKey.source} last4={settings.stripe.secretKey.last4} />
              {settings.stripe.secretKey.source !== "none" && <Badge variant={settings.stripe.secretKey.live ? "danger" : "gray"}>{settings.stripe.secretKey.live ? t("live") : t("test")}</Badge>}
            </div>
            <Field label={t("stripe.key")} hint={t("stripe.keyHint")}>
              {(control) => <Input {...control} type="password" autoComplete="off" spellCheck={false} placeholder="sk_live_..." value={stripeKey} onChange={(event) => setStripeKey(event.target.value)} />}
            </Field>
          </div>
          <Field label={t("stripe.displayName")} hint={t("stripe.displayNameHint")}>
            {(control) => <Input {...control} maxLength={60} value={displayName} onChange={(event) => setDisplayName(event.target.value)} />}
          </Field>
          <details className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-sm text-text-2">{t("stripe.advanced")}</summary>
            <div className="mt-3 flex flex-col gap-4">
              <p className="text-sm text-text-3">{t("stripe.advancedHint")}</p>
              <div className="flex flex-wrap items-center gap-2 text-sm text-text-2">{t("stripe.webhookSecretState")} <SecretState source={settings.stripe.webhookSecret.source} /></div>
              <Field label={t("stripe.webhookSecret")}>
                {(control) => <Input {...control} type="password" autoComplete="off" placeholder="whsec_..." value={webhookSecret} onChange={(event) => setWebhookSecret(event.target.value)} />}
              </Field>
              <Field label={t("stripe.portalId")} hint={settings.stripe.portalConfigurationId ? t("stripe.portalCurrent", { id: settings.stripe.portalConfigurationId }) : undefined}>
                {(control) => <Input {...control} autoComplete="off" placeholder="bpc_..." value={portalId} onChange={(event) => setPortalId(event.target.value)} />}
              </Field>
            </div>
          </details>
          <div className="flex flex-wrap justify-end gap-3">
            {settings.stripe.secretKey.source === "panel" && (
              <Button variant="secondary" disabled={busy !== null} loading={busy === "remove"} onClick={() => void save("remove", { stripeSecretKey: "", stripeWebhookSecret: "" }, t("removedStripe"))}>{t("stripe.remove")}</Button>
            )}
            <Button type="submit" loading={busy === "stripe"} disabled={busy !== null && busy !== "stripe"}>{t("save")}</Button>
          </div>
        </form>

        <div className="flex flex-col gap-3 border-t border-border pt-5">
          <h3 className="font-medium text-text">{t("stripe.setupTitle")}</h3>
          <p className="text-sm text-text-3">{t("stripe.setupHint")}</p>
          {settings.webhookUrls.stripe ? (
            <div className="flex flex-col gap-1 text-sm text-text-2">{t("stripe.webhookUrl")}<Copyable value={settings.webhookUrls.stripe} /></div>
          ) : <p className="banner banner-warn">{t("noPublicUrl")}</p>}
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void runStripe("provision")} loading={busy === "provision"} disabled={!stripeReady || (busy !== null && busy !== "provision")}>{t("stripe.provision")}</Button>
            <Button variant="secondary" onClick={() => void runStripe("check")} loading={busy === "check"} disabled={!stripeReady || (busy !== null && busy !== "check")}>{t("stripe.check")}</Button>
          </div>
          {!stripeReady && <p className="text-sm text-text-3">{t("stripe.needKey")}</p>}
          {check && (
            <div className="flex flex-col gap-2 rounded-md border border-border p-4">
              <p className="text-sm text-text">{t("stripe.account", { name: check.account.name ?? check.account.id, mode: check.account.live ? t("live") : t("test") })}</p>
              <ul className="flex flex-col gap-1.5">
                {check.plans.map((plan) => <Check key={plan.slug} ok={plan.ready} label={t("stripe.planLine", { name: plan.name, price: formatBrl(plan.amountCents, locale) })} />)}
                <Check ok={check.portalReady} label={t("stripe.portalLine")} />
                <Check ok={check.webhook.ready} label={t("stripe.webhookLine")} />
              </ul>
              {check.plans.every((plan) => plan.ready) && check.portalReady && check.webhook.ready
                ? <p className="text-sm text-accent">{t("stripe.allReady")}</p>
                : <p className="text-sm text-text-3">{t("stripe.notReady")}</p>}
            </div>
          )}
        </div>
      </Card>

      <Card className="flex flex-col gap-5 p-5">
        <div>
          <h2 className="text-[16px] font-semibold text-text">{t("woovi.title")}</h2>
          <p className="text-sm text-text-3">{t("woovi.description")}</p>
        </div>
        <form noValidate onSubmit={saveWoovi} className="flex flex-col gap-4">
          <Toggle checked={wooviEnabled} onChange={setWooviEnabled} label={t("woovi.enabled")} />
          <div className="flex flex-wrap items-center gap-2 text-sm text-text-2">{t("woovi.appIdState")} <SecretState source={settings.woovi.appId.source} last4={settings.woovi.appId.last4} /></div>
          <Field label={t("woovi.appId")} hint={t("woovi.appIdHint")}>
            {(control) => <Input {...control} type="password" autoComplete="off" spellCheck={false} value={wooviAppId} onChange={(event) => setWooviAppId(event.target.value)} />}
          </Field>
          <details className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-sm text-text-2">{t("stripe.advanced")}</summary>
            <div className="mt-3 flex flex-col gap-4">
              <p className="text-sm text-text-3">{t("woovi.advancedHint")}</p>
              <div className="flex flex-wrap items-center gap-2 text-sm text-text-2">{t("woovi.tokenState")} <SecretState source={settings.woovi.webhookToken.source} /></div>
              <Field label={t("woovi.token")} hint={t("woovi.tokenHint")}>
                {(control) => (
                  <div className="flex gap-2">
                    <Input {...control} autoComplete="off" spellCheck={false} value={wooviToken} onChange={(event) => setWooviToken(event.target.value)} />
                    <Button variant="secondary" onClick={() => setWooviToken(randomToken())}>{t("woovi.generate")}</Button>
                  </div>
                )}
              </Field>
              <p className="text-sm text-text-3">{t("woovi.steps")}</p>
            </div>
          </details>
          <div className="flex justify-end">
            <Button type="submit" loading={busy === "woovi"} disabled={busy !== null && busy !== "woovi"}>{t("save")}</Button>
          </div>
        </form>

        <div className="flex flex-col gap-3 border-t border-border pt-5">
          <h3 className="font-medium text-text">{t("woovi.setupTitle")}</h3>
          <p className="text-sm text-text-3">{t("woovi.setupHint")}</p>
          {settings.webhookUrls.woovi ? (
            <div className="flex flex-col gap-1 text-sm text-text-2">{t("woovi.webhookUrl")}<Copyable value={settings.webhookUrls.woovi} /></div>
          ) : <p className="banner banner-warn">{t("noPublicUrl")}</p>}
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void runWoovi("wooviProvision")} loading={busy === "wooviProvision"} disabled={!wooviReady || (busy !== null && busy !== "wooviProvision")}>{t("woovi.provision")}</Button>
            <Button variant="secondary" onClick={() => void runWoovi("wooviCheck")} loading={busy === "wooviCheck"} disabled={!wooviReady || (busy !== null && busy !== "wooviCheck")}>{t("stripe.check")}</Button>
          </div>
          {!wooviReady && <p className="text-sm text-text-3">{t("woovi.needAppId")}</p>}
          {wooviCheck && (
            <div className="flex flex-col gap-2 rounded-md border border-border p-4">
              <ul className="flex flex-col gap-1.5">
                <Check ok={wooviCheck.tokenSaved} label={t("woovi.tokenLine")} />
                {wooviCheck.events.map((event) => <Check key={event.event} ok={event.active} label={`${t(`woovi.events.${eventKey(event.event)}`)}${event.error ? ` (${event.error})` : ""}`} />)}
              </ul>
              {wooviCheck.ready ? <p className="text-sm text-accent">{t("woovi.allReady")}</p> : <p className="text-sm text-text-3">{t("woovi.notReady")}</p>}
            </div>
          )}
        </div>
      </Card>

      <EfiCard settings={settings} onSettings={setSettings} />

      <PixKeyCard settings={settings} onSettings={setSettings} />

      <RenewalNoticesCard settings={settings} onSettings={setSettings} />
      <WelcomeNotesCard settings={settings} onSettings={setSettings} />

      {settings.updatedAt && (
        <p className="text-sm text-text-3">{t("updated", { date: formatDate(settings.updatedAt, locale), email: settings.updatedByEmail ?? "—" })}</p>
      )}
    </div>
  );
}
