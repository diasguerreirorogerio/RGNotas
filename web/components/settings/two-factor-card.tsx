"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatDate } from "@/lib/i18n-helpers";
import { ApiError, twoFactor as twoFactorApi, type TwoFactorSetup, type TwoFactorStatus } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { RecoveryCodesList, TwoFactorQr, canSubmitTwoFactorCode, cleanTwoFactorCode, twoFactorErrorKey } from "@/components/two-factor/two-factor-parts";

type Mode = { kind: "idle" } | { kind: "setup"; setup: TwoFactorSetup } | { kind: "disable" } | { kind: "regenerate" } | { kind: "codes"; codes: string[] };

const codeInput =
  "w-full max-w-[240px] rounded-[10px] border border-border bg-surface px-3 py-2 text-center font-mono text-[15px] tracking-[0.2em] text-text outline-none focus:border-accent/60";

/** Settings card: turn the authenticator app on or off and renew the recovery codes. */
export function TwoFactorCard() {
  const t = useTranslations("TwoFactor");
  const locale = useLocale();
  const { error: toastError, success } = useToast();
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [hidden, setHidden] = useState(false);
  const [mode, setMode] = useState<Mode>({ kind: "idle" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback((isCancelled: () => boolean = () => false) => {
    twoFactorApi.status()
      .then((value) => { if (!isCancelled()) setStatus(value); })
      // "View as the customer" and other borrowed sessions cannot change it.
      .catch((cause: unknown) => { if (!isCancelled() && cause instanceof ApiError && cause.status === 403) setHidden(true); });
  }, []);
  useEffect(() => {
    let cancelled = false;
    load(() => cancelled);
    return () => { cancelled = true; };
  }, [load]);

  const fail = (cause: unknown) => toastError(t(twoFactorErrorKey(cause) ?? "errors.generic"));
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await action(); } catch (cause) { setCode(""); fail(cause); } finally { setBusy(false); }
  };
  const start = () => run(async () => { setCode(""); setMode({ kind: "setup", setup: await twoFactorApi.setup() }); });
  const confirm = () => run(async () => {
    if (mode.kind === "setup") {
      const { recoveryCodes } = await twoFactorApi.enable(code);
      setMode({ kind: "codes", codes: recoveryCodes }); success(t("enabledToast"));
    } else if (mode.kind === "regenerate") {
      const { recoveryCodes } = await twoFactorApi.regenerateRecoveryCodes(code);
      setMode({ kind: "codes", codes: recoveryCodes }); success(t("regeneratedToast"));
    } else if (mode.kind === "disable") {
      await twoFactorApi.disable(code);
      setMode({ kind: "idle" }); success(t("disabledToast"));
    }
    setCode(""); load();
  });
  const cancel = () => { setMode({ kind: "idle" }); setCode(""); };

  if (hidden) return null;
  const enabled = status?.enabled === true;
  const asksCode = mode.kind === "setup" || mode.kind === "disable" || mode.kind === "regenerate";

  return (
    <section aria-labelledby="two-factor-title" className="dash-in flex flex-col gap-4 rounded-[12px] border border-border p-5">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="two-factor-title" className="text-[14px] font-medium text-text">{t("title")}</h2>
          {status && <Badge variant={enabled ? "accent" : "gray"}>{enabled ? t("on") : t("off")}</Badge>}
        </div>
        <p className="text-[13px] text-text-3">{status?.required ? t("requiredDescription") : t("description")}</p>
        {enabled && status?.enabledAt && (
          <p className="text-[12.5px] text-text-4">
            {t("enabledSince", { date: formatDate(status.enabledAt, locale) })} · {t("codesLeft", { count: status.recoveryCodesLeft })}
          </p>
        )}
      </div>

      {mode.kind === "setup" && (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] text-text-2">{t("setupSteps")}</p>
          <TwoFactorQr otpauthUrl={mode.setup.otpauthUrl} secret={mode.setup.secret} />
        </div>
      )}
      {mode.kind === "codes" && (
        <>
          <RecoveryCodesList codes={mode.codes} />
          <div><Button variant="secondary" onClick={cancel}>{t("savedDone")}</Button></div>
        </>
      )}
      {asksCode && (
        <div className="flex flex-col gap-2">
          <label htmlFor="two-factor-code" className="text-[13px] text-text-2">
            {mode.kind === "setup" ? t("confirmSetupLabel") : t("confirmActionLabel")}
          </label>
          <input
            id="two-factor-code"
            className={codeInput}
            autoComplete="one-time-code"
            inputMode={mode.kind === "setup" ? "numeric" : "text"}
            value={code}
            onChange={(event) => setCode(cleanTwoFactorCode(event.target.value))}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (canSubmitTwoFactorCode(code)) void confirm(); } }}
          />
          <div className="flex flex-wrap gap-2">
            <Button variant={mode.kind === "disable" ? "danger" : "primary"} loading={busy} disabled={!canSubmitTwoFactorCode(code) || (mode.kind === "setup" && !/^\d{6}$/.test(code))} onClick={() => void confirm()}>
              {mode.kind === "setup" ? t("turnOn") : mode.kind === "disable" ? t("turnOff") : t("regenerate")}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={cancel}>{t("cancel")}</Button>
          </div>
        </div>
      )}

      {mode.kind === "idle" && status && (
        <div className="flex flex-wrap gap-2">
          {!enabled && <Button loading={busy} onClick={() => void start()}>{t("enable")}</Button>}
          {enabled && <Button variant="secondary" onClick={() => setMode({ kind: "regenerate" })}>{t("regenerate")}</Button>}
          {enabled && !status.required && <Button variant="ghost" onClick={() => setMode({ kind: "disable" })}>{t("turnOff")}</Button>}
        </div>
      )}
    </section>
  );
}
