"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatBrl, platformAdmin, type PlatformBillingHealth } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

const DAY_MS = 86_400_000;
/** No notice for this long while a provider is on: worth a look. */
const QUIET_DAYS = 7;
export const EXTEND_DAYS = 30;

function dateTime(value: string, locale: string): string {
  return new Date(value).toLocaleString(locale === "pt" ? "pt-BR" : "en-US", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function day(value: string, locale: string): string {
  return new Date(value).toLocaleDateString(locale === "pt" ? "pt-BR" : "en-US");
}

/**
 * Admin → Cobrança: are payment notices arriving, Pix charges nobody confirmed, subscriptions in
 * arrears and plans given at no charge that end soon (with a one-click extension).
 */
export function BillingHealthCard({ stripeEnabled, wooviEnabled }: { stripeEnabled: boolean; wooviEnabled: boolean }) {
  const t = useTranslations("PaymentSettings.health");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [health, setHealth] = useState<PlatformBillingHealth | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [extending, setExtending] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  // Bumped after an extension to read the list again.
  const [version, setVersion] = useState(0);
  // When the snapshot was read: "no notice for 7 days" is measured from it, not during render.
  const [readAt, setReadAt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const next = await platformAdmin.billingHealth(controller.signal);
        if (controller.signal.aborted) return;
        setHealth(next); setFailed(false); setReadAt(Date.now());
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    };
    void load();
    return () => controller.abort();
  }, [version]);

  async function extend(tenantId: string) {
    setExtending(tenantId); setMessage(null);
    try {
      const result = await platformAdmin.extendPlan(tenantId, { days: EXTEND_DAYS, reason: t("extendReason", { days: EXTEND_DAYS }) });
      setMessage({ kind: "ok", text: result.until ? t("extended", { date: day(result.until, locale) }) : t("extendedOpen") });
      setConfirming(null);
      setVersion((v) => v + 1);
    } catch (cause) {
      setMessage({ kind: "error", text: apiError(cause, t("extendError")) });
    } finally {
      setExtending(null);
    }
  }

  const quiet = (at: string | null) => !at || readAt - new Date(at).getTime() > QUIET_DAYS * DAY_MS;

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div>
        <h2 className="text-[16px] font-semibold text-text">{t("title")}</h2>
        <p className="text-sm text-text-3">{t("description")}</p>
      </div>
      {failed && <p role="alert" className="banner banner-danger">{t("loadError")}</p>}
      {message && <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "banner banner-danger" : "banner banner-info"}>{message.text}</p>}
      {health && (
        <>
          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1 rounded-md border border-border p-3">
              <dt className="text-[12.5px] text-text-3">{t("stripe")}</dt>
              <dd className="text-sm text-text">{health.stripe.lastEventAt ? t("lastNotice", { date: dateTime(health.stripe.lastEventAt, locale) }) : t("noNotice")}</dd>
              <dd className="text-[12.5px] text-text-3">{t("last24h", { count: health.stripe.events24h })}</dd>
              {stripeEnabled && quiet(health.stripe.lastEventAt) && <dd><Badge variant="warn">{t("quiet", { days: QUIET_DAYS })}</Badge></dd>}
            </div>
            <div className="flex flex-col gap-1 rounded-md border border-border p-3">
              <dt className="text-[12.5px] text-text-3">{t("woovi")}</dt>
              <dd className="text-sm text-text">{health.woovi.lastPaidAt ? t("lastPaid", { date: dateTime(health.woovi.lastPaidAt, locale) }) : t("noPaid")}</dd>
              <dd className="text-[12.5px] text-text-3">{t("paid24h", { count: health.woovi.paid24h })}</dd>
              {wooviEnabled && health.woovi.stuckCharges.length > 0 && <dd><Badge variant="warn">{t("stuckBadge", { count: health.woovi.stuckCharges.length })}</Badge></dd>}
            </div>
            <div className="flex flex-col gap-1 rounded-md border border-border p-3">
              <dt className="text-[12.5px] text-text-3">{t("pastDue")}</dt>
              <dd className="text-sm text-text">{t("pastDueCount", { count: health.pastDueSubscriptions })}</dd>
              {health.pastDueSubscriptions > 0 && <dd><Link href="/app/admin/attention" className="text-[12.5px] text-accent underline-offset-2 hover:underline">{t("seeAttention")}</Link></dd>}
            </div>
          </dl>

          {health.woovi.stuckCharges.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium text-text">{t("stuckTitle")}</h3>
              <p className="text-[12.5px] text-text-3">{t("stuckHint")}</p>
              <ul className="flex flex-col gap-1.5">
                {health.woovi.stuckCharges.map((charge, index) => (
                  <li key={`${charge.tenantId}-${index}`} className="flex flex-wrap items-center gap-2 text-[13.5px]">
                    <Link href={`/app/admin/users/${charge.userId}`} className="text-accent underline-offset-2 hover:underline">{charge.email ?? charge.tenantId}</Link>
                    <span className="text-text-2">{formatBrl(charge.amountCents, locale)}</span>
                    <span className="text-text-3">{t("expiredAt", { date: dateTime(charge.expiresAt, locale) })}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-text">{t("grantsTitle")}</h3>
            {health.endingGrants.length === 0 ? <p className="text-[13.5px] text-text-3">{t("noGrants")}</p> : (
              <ul className="flex flex-col gap-2">
                {health.endingGrants.map((grant) => (
                  <li key={grant.tenantId} className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2 text-[13.5px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/app/admin/users/${grant.userId}`} className="text-accent underline-offset-2 hover:underline">{grant.email ?? grant.tenantId}</Link>
                      {grant.plan && <Badge variant="gray">{grant.plan}</Badge>}
                      <span className={grant.ended ? "text-danger" : "text-text-2"}>{grant.ended ? t("endedOn", { date: day(grant.until, locale) }) : t("endsOn", { date: day(grant.until, locale) })}</span>
                    </div>
                    {confirming === grant.tenantId ? (
                      <div className="flex gap-2">
                        <Button size="sm" variant="secondary" disabled={extending !== null} onClick={() => setConfirming(null)}>{t("cancel")}</Button>
                        <Button size="sm" loading={extending === grant.tenantId} disabled={extending !== null && extending !== grant.tenantId} onClick={() => void extend(grant.tenantId)}>{t("confirmExtend", { days: EXTEND_DAYS })}</Button>
                      </div>
                    ) : (
                      <Button size="sm" variant="secondary" disabled={extending !== null} onClick={() => setConfirming(grant.tenantId)}>{t("extend", { days: EXTEND_DAYS })}</Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
