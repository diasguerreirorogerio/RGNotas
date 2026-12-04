"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { platformAdmin, type DeploymentMode, type PlatformPaymentSettings } from "@/lib/platform-admin";
import { reloadPage } from "@/lib/reload-page";
import { useApiErrorText } from "@/lib/use-api-error";

const POLL_MS = 3000;
/** The API and the worker normally come back in well under a minute. */
const GIVE_UP_MS = 3 * 60_000;

/**
 * Admin → Cobrança → Modo da instalação: cloud (plans and payments) or self-hosted (unlimited, no
 * billing). Saving restarts the API and the worker; the card waits until the API answers in the
 * new mode.
 */
/** The whole dashboard reads the mode once per page load (root layout): reload to show the new one. */
const RELOAD_AFTER_MS = 2000;

export function DeploymentModeCard({ settings, onChanged, pollMs = POLL_MS, reload = reloadPage }: { settings: PlatformPaymentSettings; onChanged: (next: PlatformPaymentSettings) => void; pollMs?: number; reload?: () => void }) {
  const t = useTranslations("PaymentSettings.mode");
  const apiError = useApiErrorText();
  const running = settings.deploymentMode;
  const target: DeploymentMode = running === "cloud" ? "self_hosted" : "cloud";
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [waitingFor, setWaitingFor] = useState<DeploymentMode | null>(settings.deploymentModeRestarting ? settings.deploymentModeSaved : null);
  const [result, setResult] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const onChangedRef = useRef(onChanged);
  useEffect(() => { onChangedRef.current = onChanged; }, [onChanged]);
  const reloadRef = useRef(reload);
  useEffect(() => { reloadRef.current = reload; }, [reload]);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(reloadTimer.current), []);

  useEffect(() => {
    if (!waitingFor) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();
    const poll = async () => {
      try {
        const next = await platformAdmin.paymentSettings();
        if (stopped) return;
        if (next.deploymentModeBlocked?.mode === waitingFor) {
          // The server came back in the old mode: the .env cannot run the new one.
          setWaitingFor(null);
          onChangedRef.current(next);
          return;
        }
        if (next.deploymentMode === waitingFor) {
          setWaitingFor(null);
          setResult({ kind: "ok", text: t(waitingFor === "cloud" ? "doneCloud" : "doneSelfHosted") });
          onChangedRef.current(next);
          // Menus and pages (plans, coupons, billing) follow the mode read at page load.
          reloadTimer.current = setTimeout(() => reloadRef.current(), RELOAD_AFTER_MS);
          return;
        }
      } catch {
        // The API is restarting: keep asking.
      }
      if (stopped) return;
      if (Date.now() - startedAt > GIVE_UP_MS) {
        setWaitingFor(null);
        setResult({ kind: "error", text: t("slow") });
        return;
      }
      timer = setTimeout(() => void poll(), pollMs);
    };
    timer = setTimeout(() => void poll(), pollMs);
    return () => { stopped = true; clearTimeout(timer); };
  }, [waitingFor, pollMs, t]);

  async function confirm() {
    if (saving) return;
    setSaving(true);
    setResult(null);
    try {
      const next = await platformAdmin.setDeploymentMode(target);
      setConfirming(false);
      if (next.deploymentModeRestarting) setWaitingFor(target);
      else onChanged(next);
    } catch (cause) {
      const missing = cause instanceof ApiError && cause.code === "DEPLOYMENT_MODE_CONFIG_INVALID" ? (cause.details ?? []).map((detail) => detail.field) : [];
      setResult({ kind: "error", text: missing.length > 0 ? t("configInvalid", { keys: missing.join(", ") }) : apiError(cause, t("error")) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="flex flex-col gap-4 p-5" data-testid="deployment-mode">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-text">{t("title")}</h2>
          <p className="text-sm text-text-3">{t("description")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={running === "cloud" ? "accent" : "warn"}>{t(running === "cloud" ? "cloud" : "selfHosted")}</Badge>
          <Badge variant="gray">{settings.deploymentModeSaved ? t("sourcePanel") : t("sourceEnv")}</Badge>
        </div>
      </div>
      <p className="text-[13.5px] leading-relaxed text-text-2">{t(running === "cloud" ? "nowCloud" : "nowSelfHosted")}</p>
      {settings.deploymentModeBlocked && !waitingFor && (
        <p role="alert" className="rounded-[10px] border border-danger/40 bg-danger/10 p-3 text-[13.5px] leading-relaxed text-text">
          {t("blocked", { mode: t(settings.deploymentModeBlocked.mode === "cloud" ? "cloud" : "selfHosted"), keys: settings.deploymentModeBlocked.missing.join(", ") })}
        </p>
      )}

      {waitingFor ? (
        <p role="status" className="flex items-center gap-2 text-[13.5px] text-text-2">
          <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent/60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-accent" /></span>
          {t("restarting")}
        </p>
      ) : confirming ? (
        <div role="alert" className="flex flex-col gap-3 rounded-[10px] border border-warn/40 bg-warn/10 p-4">
          <p className="text-[13.5px] font-medium text-text">{t(target === "cloud" ? "confirmCloudTitle" : "confirmSelfHostedTitle")}</p>
          <ul className="list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-text-2">
            {(target === "cloud" ? ["cloud1", "cloud2", "cloud3", "cloud4"] : ["selfHosted1", "selfHosted2", "selfHosted3"]).map((key) => <li key={key}>{t(`consequences.${key}`)}</li>)}
          </ul>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setConfirming(false)}>{t("cancel")}</Button>
            <Button variant="accent" size="sm" loading={saving} onClick={() => void confirm()}>{t(target === "cloud" ? "confirmCloud" : "confirmSelfHosted")}</Button>
          </div>
        </div>
      ) : (
        <div>
          <Button variant="secondary" onClick={() => { setConfirming(true); setResult(null); }}>{t(target === "cloud" ? "switchToCloud" : "switchToSelfHosted")}</Button>
        </div>
      )}
      {result && <p role={result.kind === "error" ? "alert" : "status"} className={result.kind === "error" ? "text-[13.5px] text-danger" : "text-[13.5px] text-accent"}>{result.text}</p>}
    </Card>
  );
}
