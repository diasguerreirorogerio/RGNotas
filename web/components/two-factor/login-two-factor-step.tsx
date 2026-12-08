"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { auth, type TwoFactorSetup, type TwoFactorVerified } from "@/lib/api";
import { RecoveryCodesList, TwoFactorQr, canSubmitTwoFactorCode, cleanTwoFactorCode, twoFactorErrorKey } from "./two-factor-parts";

const primaryButton =
  "w-full cursor-pointer rounded-[10px] bg-[#ededec] p-3 text-center text-[14.5px] font-medium text-[#0a0a0a] transition-[color,background-color,border-color,opacity,transform,box-shadow] hover:opacity-90 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40";

/**
 * Second step of the sign-in: the code of the authenticator app (or a recovery code).
 * When the account must turn it on first (platform admins), it shows the QR code to scan
 * and, once confirmed, the recovery codes, which are shown only this one time.
 */
export function LoginTwoFactorStep({ setupRequired, onVerify, onFinished, onRestart }: {
  setupRequired: boolean;
  onVerify: (code: string) => Promise<TwoFactorVerified>;
  onFinished: (next: string | null) => void;
  onRestart: () => void;
}) {
  const t = useTranslations("TwoFactor");
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState<TwoFactorVerified | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    if (!setupRequired) return;
    let cancelled = false;
    auth.twoFactorChallengeSetup()
      .then((value) => { if (!cancelled) setSetup(value); })
      .catch((cause: unknown) => { if (cancelled) return; const key = twoFactorErrorKey(cause); setExpired(key === "errors.expired"); setError(t(key ?? "errors.generic")); });
    return () => { cancelled = true; };
  }, [setupRequired, t]);

  const submit = async () => {
    if (busy.current || !canSubmitTwoFactorCode(code)) return;
    busy.current = true; setLoading(true); setError("");
    try {
      const verified = await onVerify(code);
      if (verified.recoveryCodes?.length) setDone(verified);
      else onFinished(verified.next);
    } catch (cause) {
      const key = twoFactorErrorKey(cause);
      if (key === "errors.expired" || key === "errors.tooManyAttempts") setExpired(true);
      setCode(""); setError(t(key ?? "errors.generic"));
    } finally { busy.current = false; setLoading(false); }
  };

  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-center text-[23px] font-semibold tracking-[-0.03em]">{t("recoveryTitle")}</h1>
        <RecoveryCodesList codes={done.recoveryCodes ?? []} />
        <button type="button" className={primaryButton} onClick={() => onFinished(done.next)}>{t("savedContinue")}</button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-center text-[23px] font-semibold tracking-[-0.03em]">{setupRequired ? t("setupTitle") : t("loginTitle")}</h1>
      <p className="mx-auto max-w-[320px] text-center text-[14px] leading-relaxed text-text-3">{setupRequired ? t("setupLoginSubtitle") : t("loginSubtitle")}</p>
      {setupRequired && setup && <TwoFactorQr otpauthUrl={setup.otpauthUrl} secret={setup.secret} />}
      {!expired && (
        <input
          type="text"
          inputMode={setupRequired ? "numeric" : "text"}
          autoComplete="one-time-code"
          autoFocus
          aria-label={t("codeLabel")}
          placeholder={setupRequired ? "123456" : t("codePlaceholder")}
          value={code}
          disabled={loading || (setupRequired && !setup)}
          onChange={(event) => setCode(cleanTwoFactorCode(event.target.value))}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void submit(); } }}
          className="w-full rounded-[10px] border border-white/[0.09] bg-[#101010] px-4 py-3 text-center font-mono text-[18px] tracking-[0.2em] text-text outline-none placeholder:text-text-5 focus:border-accent/60"
        />
      )}
      {error && <p role="alert" className="rounded-[10px] border border-[#3a2218] bg-[#1c1210] px-4 py-3 text-[13px] text-danger">{error}</p>}
      {expired ? (
        <button type="button" className={primaryButton} onClick={onRestart}>{t("startOver")}</button>
      ) : (
        <button type="button" className={primaryButton} disabled={loading || !canSubmitTwoFactorCode(code)} onClick={() => void submit()}>
          {loading ? t("verifying") : t("verify")}
        </button>
      )}
      {!setupRequired && !expired && <p className="text-center text-[12.5px] text-text-4">{t("recoveryHint")}</p>}
    </div>
  );
}
