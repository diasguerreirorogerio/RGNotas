"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BarChart3, Download } from "lucide-react";
import { RevenueChart } from "@/components/reports/revenue-chart";
import { TaxesPanel } from "@/components/reports/taxes-panel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { saveBlob } from "@/lib/download";
import { formatBrl } from "@/lib/platform-admin";
import { brtToday, PERIOD_PRESETS, presetRange, type PeriodPreset } from "@/lib/report-period";
import { growth, reports, reportTables, reportXlsx, tableCsv, type ProductAnnex, type ReportLabels, type ReportTypeFilter, type RevenueReport, type ServiceAnnex } from "@/lib/reports";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";
import { XLSX_MIME } from "@/lib/xlsx";

type Tab = "byMonth" | "byCustomer" | "byItem" | "taxes";
const TABS: Tab[] = ["byMonth", "byCustomer", "byItem", "taxes"];
type MonthRow = RevenueReport["byMonth"][number];
type CustomerRow = RevenueReport["byCustomer"][number];
type ItemRow = RevenueReport["byItem"][number];

/**
 * Relatórios: revenue of the authorized notes (cancelled ones are left out) by month, customer and
 * service/product, filtered by period, company and type, in the fiscal environment in use. Each
 * table downloads as CSV; the whole report as one Excel workbook.
 */
export default function ReportsPage() {
  const t = useTranslations("Reports");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { fiscalEnvironment } = useAuth();
  const today = brtToday();
  const [preset, setPreset] = useState<PeriodPreset>("thisMonth");
  const [custom, setCustom] = useState(() => presetRange("thisMonth", today));
  const [companyId, setCompanyId] = useState("");
  const [type, setType] = useState<ReportTypeFilter>("all");
  const [companyList, setCompanyList] = useState<Company[]>([]);
  const [report, setReport] = useState<RevenueReport | null>(null);
  // The filters the shown report (or error) answers; anything else is still loading.
  const [answered, setAnswered] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("byMonth");
  const [serviceAnnex, setServiceAnnex] = useState<ServiceAnnex>("III");
  const [productAnnex, setProductAnnex] = useState<ProductAnnex>("I");

  const range = preset === "custom" ? custom : presetRange(preset, today);
  const key = JSON.stringify([range.from, range.to, companyId, type, fiscalEnvironment, companyId ? serviceAnnex : "", companyId ? productAnnex : ""]);
  const loading = answered !== key;
  const rangeValid = /^\d{4}-\d{2}-\d{2}$/.test(range.from) && /^\d{4}-\d{2}-\d{2}$/.test(range.to) && range.from <= range.to;

  useEffect(() => {
    const abort = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, abort.signal))
      .then((items) => { if (!abort.signal.aborted) setCompanyList(items); })
      .catch(() => undefined);
    return () => abort.abort();
  }, [fiscalEnvironment]);

  useEffect(() => {
    if (!rangeValid) return;
    const abort = new AbortController();
    reports.revenue({ from: range.from, to: range.to, companyId, type, serviceAnnex, productAnnex }, abort.signal)
      .then((next) => { setReport(next); setError(null); })
      .catch((cause: unknown) => { if (!abort.signal.aborted) setError(apiError(cause, t("loadFailed"))); })
      .finally(() => { if (!abort.signal.aborted) setAnswered(key); });
    return () => abort.abort();
    // The key holds every filter and the environment in use: reload when one changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, rangeValid]);

  const money = (cents: number) => formatBrl(cents, locale);
  const number = (value: number) => new Intl.NumberFormat(locale === "pt" ? "pt-BR" : locale, { maximumFractionDigits: 4 }).format(value);
  const monthLabel = (month: string, short = false) => {
    const [y, m] = month.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(locale === "pt" ? "pt-BR" : "en-US", short ? { month: "short", year: "2-digit", timeZone: "UTC" } : { month: "long", year: "numeric", timeZone: "UTC" });
  };
  const percent = (rate: number) => new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(rate);
  const day = (value: string) => value.split("-").reverse().join("/");

  const labels: ReportLabels = useMemo(() => ({
    month: t("col.month"), customer: t("col.customer"), taxId: t("col.taxId"), kind: t("col.kind"), code: t("col.code"),
    description: t("col.description"), quantity: t("col.quantity"), notes: t("col.notes"), amount: t("col.amount"),
    service: t("kind.service"), product: t("kind.product"), anonymous: t("anonymous"),
    nfse: t("type.nfse"), nfe: t("type.nfe"), nfce: t("type.nfce"),
    byMonth: t("tab.byMonth"), byCustomer: t("tab.byCustomer"), byItem: t("tab.byItem"),
    taxes: t("tab.taxes"), tax: t("taxes.tax"), iss: t("taxes.iss"), issWithheld: t("taxes.issWithheld"),
    federalWithheld: t("taxes.federalWithheld"), approximateTaxes: t("taxes.approximateTaxes"), simplesCredit: t("taxes.simplesCredit"),
    rbt12: t("taxes.col.rbt12"), serviceRate: t("taxes.serviceRate"), productRate: t("taxes.productRate"), simplesEstimate: t("taxes.estimate"),
  }), [t]);

  const fileBase = report ? `faturamento-${report.from}-a-${report.to}` : "faturamento";
  const downloadCsv = () => {
    if (!report) return;
    saveBlob(new Blob([tableCsv(reportTables(report, labels)[tab])], { type: "text/csv;charset=utf-8" }), `${fileBase}-${t(`file.${tab}`)}.csv`);
  };
  const downloadXlsx = () => {
    if (!report) return;
    const bytes = reportXlsx(report, labels);
    saveBlob(new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: XLSX_MIME }), `${fileBase}.xlsx`);
  };

  const monthColumns: Column<MonthRow>[] = [
    { id: "month", header: labels.month, primary: true, cell: (row) => <span className="capitalize">{monthLabel(row.month)}</span> },
    { id: "notes", header: labels.notes, align: "right", cell: (row) => number(row.count) },
    { id: "nfse", header: labels.nfse, align: "right", hideOnMobile: true, cell: (row) => money(row.byType.nfse.amountCents) },
    { id: "nfe", header: labels.nfe, align: "right", hideOnMobile: true, cell: (row) => money(row.byType.nfe.amountCents) },
    { id: "nfce", header: labels.nfce, align: "right", hideOnMobile: true, cell: (row) => money(row.byType.nfce.amountCents) },
    { id: "amount", header: labels.amount, align: "right", cell: (row) => <span className="font-medium text-text">{money(row.amountCents)}</span> },
  ];
  const customerColumns: Column<CustomerRow>[] = [
    { id: "customer", header: labels.customer, primary: true, cell: (row) => row.name ?? (row.taxId ? "—" : <span className="text-text-3">{labels.anonymous}</span>) },
    { id: "taxId", header: labels.taxId, hideOnMobile: true, cell: (row) => <span className="tabular-nums">{row.taxId ?? "—"}</span> },
    { id: "notes", header: labels.notes, align: "right", cell: (row) => number(row.count) },
    { id: "amount", header: labels.amount, align: "right", cell: (row) => <span className="font-medium text-text">{money(row.amountCents)}</span> },
  ];
  const itemColumns: Column<ItemRow>[] = [
    { id: "description", header: labels.description, primary: true, cell: (row) => <span>{row.description ?? "—"}{row.code && <span className="ml-2 text-[12.5px] text-text-4">{row.code}</span>}</span> },
    { id: "kind", header: labels.kind, hideOnMobile: true, cell: (row) => (row.kind === "service" ? labels.service : labels.product) },
    { id: "quantity", header: labels.quantity, align: "right", hideOnMobile: true, cell: (row) => number(row.quantity) },
    { id: "notes", header: labels.notes, align: "right", cell: (row) => number(row.count) },
    { id: "amount", header: labels.amount, align: "right", cell: (row) => <span className="font-medium text-text">{money(row.amountCents)}</span> },
  ];

  const empty = report !== null && report.totals.count === 0;
  const average = report && report.totals.count > 0 ? Math.round(report.totals.amountCents / report.totals.count) : 0;
  const previousAverage = report && report.previous.totals.count > 0 ? Math.round(report.previous.totals.amountCents / report.previous.totals.count) : 0;
  const change = (current: number, previous: number, format: (value: number) => string) => {
    const rate = growth(current, previous);
    if (rate === null) return <span className="text-[12.5px] text-text-4">{t("compare.none")}</span>;
    const tone = rate > 0 ? "text-accent" : rate < 0 ? "text-danger" : "text-text-3";
    const signed = `${rate > 0 ? "+" : ""}${percent(rate)}`;
    return <span className="text-[12.5px] text-text-3"><span className={`font-medium ${tone}`}>{signed}</span> {t("compare.vs", { value: format(previous) })}</span>;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={report && !empty ? (
          <>
            <Link href="/app/reports/mei" className="btn btn-ghost">{t("meiLink")}</Link>
            <Button variant="secondary" onClick={downloadCsv}><Download size={15} aria-hidden /> {t("downloadCsv")}</Button>
            <Button onClick={downloadXlsx}><Download size={15} aria-hidden /> {t("downloadXlsx")}</Button>
          </>
        ) : <Link href="/app/reports/mei" className="btn btn-ghost">{t("meiLink")}</Link>}
      />

      <Card className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4" data-testid="report-filters">
        <Field label={t("filter.period")}>
          {(control) => (
            <Select {...control} value={preset} onChange={(event) => { const next = event.target.value as PeriodPreset; if (next === "custom") setCustom(range); setPreset(next); }}>
              {PERIOD_PRESETS.map((p) => <option key={p} value={p}>{t(`preset.${p}`)}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t("filter.company")}>
          {(control) => (
            <Select {...control} value={companyId} onChange={(event) => setCompanyId(event.target.value)}>
              <option value="">{t("filter.allCompanies")}</option>
              {companyList.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t("filter.type")}>
          {(control) => (
            <Select {...control} value={type} onChange={(event) => setType(event.target.value as ReportTypeFilter)}>
              <option value="all">{t("filter.allTypes")}</option>
              <option value="nfse">{t("type.nfse")}</option>
              <option value="nfe">{t("type.nfe")}</option>
              <option value="nfce">{t("type.nfce")}</option>
            </Select>
          )}
        </Field>
        {preset === "custom" ? (
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("filter.from")}>{(control) => <Input {...control} type="date" max={custom.to} value={custom.from} onChange={(event) => setCustom((c) => ({ ...c, from: event.target.value }))} />}</Field>
            <Field label={t("filter.to")}>{(control) => <Input {...control} type="date" min={custom.from} value={custom.to} onChange={(event) => setCustom((c) => ({ ...c, to: event.target.value }))} />}</Field>
          </div>
        ) : (
          <div className="flex flex-col justify-end pb-2 text-[13.5px] text-text-3" data-testid="report-range">{t("range", { from: range.from.split("-").reverse().join("/"), to: range.to.split("-").reverse().join("/") })}</div>
        )}
        <p className="text-[13px] text-text-4 sm:col-span-2 lg:col-span-4">{t(fiscalEnvironment === "live" ? "noteLive" : "noteTest")}</p>
      </Card>

      {!rangeValid && <p role="alert" className="banner banner-danger">{t("rangeInvalid")}</p>}
      {error && <p role="alert" className="banner banner-danger">{error}</p>}

      {loading && !report && !error ? (
        <DataTableSkeleton label={t("loading")} />
      ) : empty ? (
        <EmptyState icon={BarChart3} title={t("emptyTitle")} description={t("emptyBody")} />
      ) : report ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3" data-testid="report-totals">
            <Card className="flex flex-col gap-1 p-4"><span className="text-[13px] text-text-3">{t("total")}</span><span className="text-[22px] font-semibold tabular-nums text-text">{money(report.totals.amountCents)}</span>{change(report.totals.amountCents, report.previous.totals.amountCents, money)}</Card>
            <Card className="flex flex-col gap-1 p-4"><span className="text-[13px] text-text-3">{t("notes")}</span><span className="text-[22px] font-semibold tabular-nums text-text">{number(report.totals.count)}</span>{change(report.totals.count, report.previous.totals.count, number)}</Card>
            <Card className="flex flex-col gap-1 p-4"><span className="text-[13px] text-text-3">{t("average")}</span><span className="text-[22px] font-semibold tabular-nums text-text">{money(average)}</span>{change(average, previousAverage, money)}</Card>
          </div>
          <p className="-mt-3 text-[12.5px] text-text-4" data-testid="report-previous">{t("compare.period", { from: day(report.previous.from), to: day(report.previous.to) })}</p>
          {report.byMonth.length > 0 && (
            <Card className="p-5">
              <RevenueChart months={report.byMonth} title={t("chart")} typeLabel={(type) => t(`type.${type}`)} monthLabel={monthLabel} money={money} />
            </Card>
          )}
          {report.truncated && <p role="status" className="banner banner-info">{t("truncated")}</p>}
          <div role="tablist" aria-label={t("tabs")} className="flex flex-wrap gap-1 border-b border-border">
            {TABS.map((key) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
                className={tab === key ? "-mb-px border-b-2 border-accent px-3 py-2 text-[14px] font-medium text-text" : "-mb-px border-b-2 border-transparent px-3 py-2 text-[14px] text-text-3 hover:text-text"}>
                {t(`tab.${key}`)}
              </button>
            ))}
          </div>
          <div role="tabpanel" aria-busy={loading}>
            {tab === "byMonth" && <DataTable caption={t("tab.byMonth")} columns={monthColumns} rows={report.byMonth} rowKey={(row) => row.month} />}
            {tab === "byCustomer" && <DataTable caption={t("tab.byCustomer")} columns={customerColumns} rows={report.byCustomer} rowKey={(row) => row.taxId ?? "anonymous"} />}
            {tab === "byItem" && <DataTable caption={t("tab.byItem")} columns={itemColumns} rows={report.byItem} rowKey={(row) => `${row.kind}:${row.code ?? ""}:${row.description ?? ""}`} />}
            {tab === "taxes" && (
              <TaxesPanel report={report} serviceAnnex={serviceAnnex} productAnnex={productAnnex} onServiceAnnex={setServiceAnnex} onProductAnnex={setProductAnnex} money={money} percent={percent} monthLabel={monthLabel} />
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
