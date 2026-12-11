"use client";

import { useCallback, useEffect, useState } from "react";
import { Laptop, Smartphone } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ApiError, sessionDevices, type SessionDevice } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useApiErrorText } from "@/lib/use-api-error";

const METHOD_KEYS: Record<string, string> = { "magic-link": "methodEmail", "oauth-google": "methodGoogle", "oauth-github": "methodGithub", passkey: "methodPasskey" };

function when(value: string, locale: string): string {
  return new Date(value).toLocaleString(locale === "pt" ? "pt-BR" : "en-US", { dateStyle: "short", timeStyle: "short" });
}

/** Settings → Sessões e dispositivos: where the person is signed in, and ending those sessions. */
export function SessionsCard() {
  const t = useTranslations("Sessions");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { error: toastError, success } = useToast();
  const [devices, setDevices] = useState<SessionDevice[] | null>(null);
  const [hidden, setHidden] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback((isCancelled: () => boolean = () => false) => {
    sessionDevices.list()
      .then((value) => { if (!isCancelled()) { setDevices(value); setFailed(false); } })
      .catch((cause: unknown) => {
        if (isCancelled()) return;
        // "View as the customer" and other borrowed sessions do not see the person's devices.
        if (cause instanceof ApiError && cause.status === 403) setHidden(true);
        else setFailed(true);
      });
  }, []);
  useEffect(() => {
    let cancelled = false;
    load(() => cancelled);
    return () => { cancelled = true; };
  }, [load]);

  const run = async (key: string, action: () => Promise<string>) => {
    if (busy) return;
    setBusy(key);
    try { success(await action()); load(); }
    catch (cause) { toastError(apiError(cause, t("error"))); }
    finally { setBusy(null); }
  };
  const revoke = (id: string) => run(id, async () => { await sessionDevices.revoke(id); return t("revoked"); });
  const revokeOthers = () => run("others", async () => t("revokedOthers", { count: (await sessionDevices.revokeOthers()).revoked }));

  if (hidden) return null;
  const others = devices?.filter((device) => !device.current).length ?? 0;

  return (
    <section id="sessions" aria-labelledby="sessions-title" className="dash-in flex scroll-mt-20 flex-col gap-4 rounded-[12px] border border-border p-5">
      <div className="flex flex-col gap-1">
        <h2 id="sessions-title" className="text-[14px] font-medium text-text">{t("title")}</h2>
        <p className="text-[13px] text-text-3">{t("description")}</p>
      </div>
      {failed && <p role="alert" className="text-[13px] text-danger">{t("loadError")}</p>}
      {devices && (
        <ul className="flex flex-col divide-y divide-border rounded-[10px] border border-border" data-testid="session-list">
          {devices.map((device) => {
            const Icon = device.mobile ? Smartphone : Laptop;
            const name = device.browser && device.os ? t("deviceName", { browser: device.browser, os: device.os }) : device.browser ?? device.os ?? t("unknownDevice");
            const method = device.loginMethod && METHOD_KEYS[device.loginMethod] ? t(METHOD_KEYS[device.loginMethod]) : null;
            return (
              <li key={device.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Icon className="h-4 w-4 shrink-0 text-text-3" aria-hidden />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] text-text">{name}</span>
                    {device.current && <Badge variant="accent">{t("thisDevice")}</Badge>}
                  </div>
                  <span className="text-[12px] text-text-4">
                    {[
                      device.current ? t("activeNow") : t("lastSeen", { date: when(device.lastSeenAt, locale) }),
                      t("signedIn", { date: when(device.createdAt, locale) }),
                      method,
                      device.ipPrefix ? t("network", { ip: device.ipPrefix }) : null,
                    ].filter(Boolean).join(" · ")}
                  </span>
                </div>
                {!device.current && (
                  <Button variant="ghost" size="sm" loading={busy === device.id} disabled={busy !== null} onClick={() => void revoke(device.id)} aria-label={t("revokeLabel", { device: name })}>
                    {t("revoke")}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {others > 0 && (
        <div><Button variant="secondary" size="sm" loading={busy === "others"} disabled={busy !== null} onClick={() => void revokeOthers()}>{t("revokeOthers")}</Button></div>
      )}
    </section>
  );
}
