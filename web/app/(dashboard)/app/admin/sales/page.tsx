"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { formatBrl, platformAdmin, type PlatformSalesReport } from "@/lib/platform-admin";
import { salesCsv } from "@/lib/sales-csv";
import { useApiErrorText } from "@/lib/use-api-error";

/** Today in Brasília (YYYY-MM-DD) and the day `days` before it. */
function brDay(offsetDays = 0): string {
  return new Date(Date.now() - 3 * 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

function Breakdown({ title, rows, empty }: { title: string; rows: Array<{ key: string; label: string; count: string; amount: string }>; empty: string }) {
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="text-[14px] font-medium">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-text-3">{empty}</p> : (
        <table className="w-full text-left text-sm">
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-border first:border-t-0">
                <th scope="row" className="py-1.5 pr-3 font-normal">{row.label}</th>
                <td className="py-1.5 pr-3 text-text-3">{row.count}</td>
                <td className="py-1.5 text-right tabular-nums">{row.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export default function AdminSalesPage() {
  const t = useTranslations("Admin.sales");
  const tc = useTranslations("Admin.common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [from, setFrom] = useState(() => brDay(-29));
  const [to, setTo] = useState(() => brDay());
  const key = `${from}|${to}`;
  const [result, setResult] = useState<{ key: string; report?: PlatformSalesReport; error?: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const money = (cents: number) => formatBrl(cents, locale);

  useEffect(() => {
    if (!from || !to) return;
    const controller = new AbortController();
    const current = `${from}|${to}`;
    platformAdmin.sales({ from, to }, controller.signal).then(
      (report) => setResult({ key: current, report }),
      (cause: unknown) => { if (!controller.signal.aborted) setResult({ key: current, error: apiError(cause, tc("loadFailed")) }); },
    );
    return () => controller.abort();
  }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps -- reload on the period only

  const current = result?.key === key ? result : null;
  const report = current?.report;
  const providerLabel = (provider: string) => { const key = provider === "stripe" ? "card" : provider; return t.has(`providers.${key}`) ? t(`providers.${key}`) : provider; };
  const cycleLabel = (cycle: string | null) => (cycle && t.has(`cycles.${cycle}`) ? t(`cycles.${cycle}`) : cycle ?? "");
  const periodLabel = (period: string, short = false) => {
    const [y, m, d] = period.split("-").map(Number) as [number, number, number?];
    const date = new Date(Date.UTC(y, m - 1, d ?? 1, 12));
    const tag = locale === "pt" ? "pt-BR" : "en-US";
    return d
      ? date.toLocaleDateString(tag, { day: "2-digit", month: short ? "2-digit" : "short", timeZone: "UTC" })
      : date.toLocaleDateString(tag, { month: "short", year: short ? "2-digit" : "numeric", timeZone: "UTC" });
  };
  const count = (n: number) => t("count", { count: n });

  async function exportCsv() {
    setExporting(true); setExportError(null);
    try {
      const rows = await platformAdmin.salesPayments({ from, to });
      const url = URL.createObjectURL(new Blob([salesCsv(rows)], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `vendas-${from}-a-${to}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (cause) { setExportError(apiError(cause, t("exportFailed"))); }
    finally { setExporting(false); }
  }

  const max = Math.max(1, ...(report?.series ?? []).map((p) => p.amountCents));
  const labelEvery = Math.max(1, Math.ceil((report?.series.length ?? 0) / 12));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} subtitle={t("description")} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[13px]"><span className="text-text-3">{t("from")}</span><Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-[13px]"><span className="text-text-3">{t("to")}</span><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => { setFrom(brDay(-6)); setTo(brDay()); }}>{t("last7")}</Button>
          <Button variant="secondary" size="sm" onClick={() => { setFrom(brDay(-29)); setTo(brDay()); }}>{t("last30")}</Button>
          <Button variant="secondary" size="sm" onClick={() => { setFrom(`${brDay().slice(0, 4)}-01-01`); setTo(brDay()); }}>{t("thisYear")}</Button>
        </div>
        <Button className="sm:ml-auto" onClick={() => void exportCsv()} loading={exporting} disabled={!report || report.totals.count === 0}>{t("export")}</Button>
      </div>
      {exportError && <p role="alert" className="text-sm text-danger">{exportError}</p>}
      {!current && <p className="text-sm text-text-3">{t("loading")}</p>}
      {current?.error && <EmptyState tone="danger" title={current.error} />}
      {report && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              { label: t("totals.amount"), value: money(report.totals.amountCents) },
              { label: t("totals.count"), value: String(report.totals.count) },
              { label: t("totals.average"), value: report.totals.count ? money(Math.round(report.totals.amountCents / report.totals.count)) : "—" },
              { label: t("totals.discount"), value: money(report.totals.discountCents) },
            ].map((tile) => (
              <Card key={tile.label} className="flex flex-col gap-1 p-4">
                <span className="eyebrow">{tile.label}</span>
                <span className="text-[20px] font-medium tabular-nums">{tile.value}</span>
              </Card>
            ))}
          </div>
          <p className="text-[13px] text-text-3">
            {t("accounts", { count: report.totals.accounts })}
            {report.totals.reversedCount > 0 && <> · {t("reversed", { count: report.totals.reversedCount, amount: money(report.totals.reversedCents) })}</>}
          </p>
          <Card className="p-5">
            <figure className="flex flex-col gap-3" data-testid="sales-chart">
              <figcaption className="text-[14px] font-medium">{t(report.group === "month" ? "chartMonth" : "chartDay")}</figcaption>
              <div aria-hidden className="flex h-40 items-end gap-1">
                {report.series.map((p) => (
                  <div key={p.period} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${periodLabel(p.period)}: ${money(p.amountCents)}`}>
                    <div className="rounded-t-[3px] bg-accent" style={{ height: `${(p.amountCents / max) * 100}%`, minHeight: p.amountCents > 0 ? 2 : 0 }} />
                  </div>
                ))}
              </div>
              <div aria-hidden className="flex gap-1">
                {report.series.map((p, index) => <span key={p.period} className="min-w-0 flex-1 truncate text-center text-[10.5px] text-text-4">{index % labelEvery === 0 ? periodLabel(p.period, true) : ""}</span>)}
              </div>
              <table className="sr-only">
                <caption>{t(report.group === "month" ? "chartMonth" : "chartDay")}</caption>
                <tbody>{report.series.map((p) => <tr key={p.period}><th scope="row">{periodLabel(p.period)}</th><td>{money(p.amountCents)}</td><td>{count(p.count)}</td></tr>)}</tbody>
              </table>
            </figure>
          </Card>
          <div className="grid gap-4 lg:grid-cols-3">
            <Breakdown
              title={t("byPlan")}
              empty={tc("empty")}
              rows={report.byPlan.map((r) => ({
                key: `${r.kind}:${r.planSlug}:${r.cycle}`,
                label: r.kind === "avulso" ? t("avulso", { units: r.units }) : `${r.planName ?? r.planSlug ?? "—"} · ${cycleLabel(r.cycle)}`,
                count: count(r.count),
                amount: money(r.amountCents),
              }))}
            />
            <Breakdown
              title={t("byProvider")}
              empty={tc("empty")}
              rows={report.byProvider.map((r) => ({ key: r.provider, label: providerLabel(r.provider), count: count(r.count), amount: money(r.amountCents) }))}
            />
            <Breakdown
              title={t("byCoupon")}
              empty={t("noCoupons")}
              rows={report.byCoupon.map((r) => ({ key: r.code, label: r.code, count: count(r.count), amount: t("couponAmount", { amount: money(r.amountCents), discount: money(r.discountCents) }) }))}
            />
          </div>
        </>
      )}
    </div>
  );
}
