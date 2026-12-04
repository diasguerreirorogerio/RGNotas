"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Card } from "@/components/ui/card";
import { useBillingEnabled } from "@/lib/deployment-config-context";
import { formatBrl, platformAdmin, type PlatformBusinessMetrics } from "@/lib/platform-admin";
import { useApiErrorText } from "@/lib/use-api-error";

type Series = "signups" | "revenueCents" | "liveInvoices";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[12.5px] text-text-3">{label}</p>
      <p className="mt-0.5 text-[22px] font-semibold tabular-nums text-text">{value}</p>
      {hint && <p className="text-[12px] text-text-4">{hint}</p>}
    </div>
  );
}

function Block({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section aria-label={title}>
      <Card className="p-5">
        <h2 className="text-[15px] font-semibold text-text">{title}</h2>
        <div className="mt-4">{children}</div>
        {note && <p className="mt-4 text-[13px] text-text-3">{note}</p>}
      </Card>
    </section>
  );
}

/**
 * Admin → Visão geral: MRR, paying accounts and cancellations, the onboarding funnel, coupons and
 * the last 12 months. The money parts only show with billing on.
 */
export function BusinessMetrics() {
  const t = useTranslations("Admin.business");
  const tc = useTranslations("Admin.common");
  const locale = useLocale();
  const billing = useBillingEnabled();
  const apiError = useApiErrorText();
  const [data, setData] = useState<PlatformBusinessMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [series, setSeries] = useState<Series>(billing ? "revenueCents" : "signups");

  useEffect(() => {
    const controller = new AbortController();
    platformAdmin.businessMetrics(controller.signal)
      .then((value) => { setData(value); setError(null); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(apiError(cause, tc("loadFailed"))); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) return <p role="alert" className="text-[14px] text-danger">{error}</p>;
  if (!data) return null;

  const number = (value: number) => new Intl.NumberFormat(locale).format(value);
  const percent = (part: number, whole: number) =>
    whole === 0 ? "—" : new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(part / whole);
  const monthLabel = (month: string) => {
    const [year, mm] = month.split("-").map(Number);
    return new Intl.DateTimeFormat(locale, { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(Date.UTC(year, mm - 1, 1)));
  };
  const format = (value: number) => (series === "revenueCents" ? formatBrl(value, locale) : number(value));

  const { subscriptions: s, funnel: f, coupons: c } = data;
  const steps = [
    { key: "signups", value: f.signups },
    { key: "withCompany", value: f.withCompany },
    { key: "withCertificate", value: f.withCertificate },
    { key: "withInvoice", value: f.withInvoice },
    ...(billing ? [{ key: "paid", value: f.paid }] : []),
  ] as const;
  const options: Series[] = billing ? ["revenueCents", "signups", "liveInvoices"] : ["signups", "liveInvoices"];
  const max = Math.max(1, ...data.months.map((m) => m[series]));

  return (
    <>
      {billing && (
        <Block title={t("subscriptions")} note={t("subscriptionsNote")}>
          <div className="grid gap-5 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label={t("mrr")} value={formatBrl(s.mrrCents, locale)} />
            <Stat label={t("paying")} value={number(s.paying)} />
            <Stat label={t("averageTicket")} value={s.averageTicketCents === null ? "—" : formatBrl(s.averageTicketCents, locale)} />
            <Stat label={t("lapsed")} value={number(s.lapsedThisMonth)} hint={t("lapsedHint")} />
            <Stat label={t("cancelling")} value={number(s.cancellingAtPeriodEnd)} hint={t("cancellingHint")} />
          </div>
        </Block>
      )}

      <Block title={t("funnel", { days: f.days })} note={t("funnelNote")}>
        <ol className="flex flex-col gap-2.5">
          {steps.map((step) => (
            <li key={step.key} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-[13.5px] sm:grid-cols-[14rem_1fr_auto]">
              <span className="truncate text-text-2">{t(`steps.${step.key}`)}</span>
              <span aria-hidden className="h-2.5 overflow-hidden rounded-full bg-active">
                <span className="block h-full rounded-full bg-accent" style={{ width: f.signups === 0 ? "0%" : `${(step.value / f.signups) * 100}%` }} />
              </span>
              <span className="tabular-nums text-text">{number(step.value)} <span className="text-text-4">({percent(step.value, f.signups)})</span></span>
            </li>
          ))}
        </ol>
      </Block>

      {billing && (
        <Block title={t("coupons", { days: c.days })}>
          <div className="grid gap-5 sm:grid-cols-2">
            <Stat label={t("redemptions")} value={number(c.redemptions)} />
            <Stat label={t("discount")} value={formatBrl(c.discountCents, locale)} />
          </div>
          {c.top.length > 0 && (
            <table className="mt-4 w-full text-left text-[13.5px]">
              <thead><tr className="text-text-3"><th className="pb-1 font-medium">{t("code")}</th><th className="pb-1 text-right font-medium">{t("redemptions")}</th><th className="pb-1 text-right font-medium">{t("discount")}</th></tr></thead>
              <tbody>
                {c.top.map((row) => (
                  <tr key={row.code} className="border-t border-border">
                    <td className="py-1.5 font-mono">{row.code}</td>
                    <td className="py-1.5 text-right tabular-nums">{number(row.redemptions)}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatBrl(row.discountCents, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Block>
      )}

      <Block title={t("months")}>
        <div role="group" aria-label={t("seriesLabel")} className="mb-4 flex flex-wrap gap-1.5">
          {options.map((option) => (
            <button key={option} type="button" aria-pressed={series === option} onClick={() => setSeries(option)}
              className={`rounded-full border px-3 py-1 text-[12.5px] ${series === option ? "border-accent bg-accent/10 text-text" : "border-border text-text-3 hover:text-text"}`}>
              {t(`series.${option}`)}
            </button>
          ))}
        </div>
        <div aria-hidden className="flex h-40 items-end gap-1.5">
          {data.months.map((m) => (
            <div key={m.month} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${monthLabel(m.month)}: ${format(m[series])}`}>
              <div className="rounded-t-[4px] bg-accent" style={{ height: `${(m[series] / max) * 100}%`, minHeight: m[series] > 0 ? 2 : 0 }} />
            </div>
          ))}
        </div>
        <div aria-hidden className="mt-1.5 flex gap-1.5">
          {data.months.map((m) => <span key={m.month} className="min-w-0 flex-1 truncate text-center text-[10.5px] text-text-4">{monthLabel(m.month)}</span>)}
        </div>
        <table className="sr-only">
          <caption>{t(`series.${series}`)}</caption>
          <tbody>{data.months.map((m) => <tr key={m.month}><th scope="row">{monthLabel(m.month)}</th><td>{format(m[series])}</td></tr>)}</tbody>
        </table>
      </Block>
    </>
  );
}
