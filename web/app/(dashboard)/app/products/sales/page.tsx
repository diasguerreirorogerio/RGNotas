"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { saveBlob } from "@/lib/download";
import {
  daysWithoutSale, defaultSalesPeriod, productSales, productSalesFileName, productSalesXlsx, sortSales,
  type IdleProduct, type ProductSalesLine, type ProductSalesReport, type SalesSort,
} from "@/lib/product-sales";
import { formatQuantity } from "@/lib/stock";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What sold in a period (net of devoluções), largest first, and the products that did not sell. */
export default function ProductSalesPage() {
  const t = useTranslations("Products.sales");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { fiscalEnvironment } = useAuth();
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const money = (value: string) => new Intl.NumberFormat(tag, { style: "currency", currency: "BRL" }).format(Number(value));
  const pct = (value: number) => `${new Intl.NumberFormat(tag, { maximumFractionDigits: 1 }).format(value)}%`;
  const qty = (value: string | null, unit: string) => (value === null ? "—" : `${formatQuantity(Number(value), locale)} ${unit}`.trim());
  const day = (value: string) => new Intl.DateTimeFormat(tag, { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(value));

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [period, setPeriod] = useState(() => defaultSalesPeriod());
  const [sort, setSort] = useState<SalesSort>("amount");
  const [loaded, setLoaded] = useState<{ key: string; report: ProductSalesReport | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => current || list[0]?.id || ""); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCompanies([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts change with the language, not with the data
  }, [fiscalEnvironment]);

  const key = `${companyId}|${period.from}|${period.to}`;
  useEffect(() => {
    if (!companyId || !DAY.test(period.from) || !DAY.test(period.to)) return;
    const controller = new AbortController();
    productSales.get(companyId, period, controller.signal)
      .then((report) => { if (!controller.signal.aborted) { setLoaded({ key, report }); setError(null); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setLoaded({ key, report: null }); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts change with the language, not with the data
  }, [key]);

  const current = loaded?.key === key ? loaded : null;
  const report = current?.report ?? null;
  const company = companies?.find((c) => c.id === companyId);
  const companyName = company?.tradeName || company?.legalName || "";
  const loading = companies === null || (companyId !== "" && current === null);

  const soldColumns: Column<ProductSalesLine>[] = [
    { id: "description", header: t("columns.product"), primary: true, cell: (l) => (
      <span className="flex flex-col">
        <span className="font-medium text-text">{l.description}</span>
        {l.code && <span className="font-mono text-[12px] text-text-3">{l.code}</span>}
      </span>
    ) },
    { id: "quantity", header: t("columns.quantity"), align: "right" as const, cell: (l) => <span className={`text-[13px] tabular-nums ${Number(l.quantity) < 0 ? "text-danger" : "text-text-2"}`}>{qty(l.quantity, l.unit)}</span> },
    { id: "returned", header: t("columns.returned"), align: "right" as const, hideOnMobile: true, cell: (l) => <span className="text-[13px] tabular-nums text-text-3">{Number(l.returned) > 0 ? qty(l.returned, l.unit) : "—"}</span> },
    { id: "amount", header: t("columns.amount"), align: "right" as const, cell: (l) => <span className="text-[13px] tabular-nums text-text">{money(l.amount)}</span> },
    { id: "profit", header: t("columns.profit"), align: "right" as const, hideOnMobile: true, cell: (l) => <span className={`text-[13px] tabular-nums ${l.profit != null && Number(l.profit) < 0 ? "text-danger" : "text-text-2"}`}>{l.profit == null ? "—" : money(l.profit)}</span> },
    { id: "margin", header: t("columns.margin"), align: "right" as const, cell: (l) => l.margin == null ? <span className="text-[13px] text-text-3" title={t("noCost")}>—</span> : <span className={`text-[13px] tabular-nums ${l.margin < 0 ? "font-medium text-danger" : "text-text-2"}`}>{pct(l.margin)}</span> },
    { id: "notes", header: t("columns.notes"), align: "right" as const, hideOnMobile: true, cell: (l) => <span className="text-[13px] tabular-nums text-text-3">{l.notes}</span> },
    { id: "stock", header: t("columns.stock"), align: "right" as const, hideOnMobile: true, cell: (l) => <span className="text-[13px] tabular-nums text-text-3">{qty(l.stockQuantity, l.unit)}</span> },
  ];
  const idleColumns: Column<IdleProduct>[] = [
    { id: "description", header: t("columns.product"), primary: true, cell: (p) => (
      <span className="flex flex-col">
        <span className="font-medium text-text">{p.description}</span>
        {p.code && <span className="font-mono text-[12px] text-text-3">{p.code}</span>}
      </span>
    ) },
    { id: "stock", header: t("columns.stock"), align: "right" as const, cell: (p) => <span className="text-[13px] tabular-nums text-text-2">{qty(p.stockQuantity, p.unit)}</span> },
    { id: "lastSale", header: t("columns.lastSale"), align: "right" as const, cell: (p) => {
      const days = report ? daysWithoutSale(p.lastSoldAt, report.to) : null;
      return <span className="text-[13px] text-text-3">{p.lastSoldAt && days !== null ? t("lastSale", { date: day(p.lastSoldAt), days }) : t("noSaleInYear")}</span>;
    } },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Link href="/app/products" className="btn btn-ghost w-fit"><ArrowLeft size={15} aria-hidden /> {t("back")}</Link>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={report && (report.products.length > 0 || report.idle.length > 0) ? (
          <Button variant="secondary" onClick={() => saveBlob(productSalesXlsx(report, companyName), productSalesFileName(companyName, report.from, report.to))}><Download size={16} aria-hidden /> {t("download")}</Button>
        ) : undefined}
      />

      <div className="flex flex-wrap items-end gap-4">
        {companies && companies.length > 1 && (
          <Field label={t("company")}>
            {(c) => (
              <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => setCompanyId(event.target.value)}>
                {companies.map((item) => <option key={item.id} value={item.id}>{item.tradeName || item.legalName}</option>)}
              </Select>
            )}
          </Field>
        )}
        <Field label={t("from")}>
          {(c) => <input {...c} type="date" className="field max-w-[200px]" value={period.from} onChange={(event) => setPeriod((p) => ({ ...p, from: event.target.value }))} />}
        </Field>
        <Field label={t("to")}>
          {(c) => <input {...c} type="date" className="field max-w-[200px]" value={period.to} onChange={(event) => setPeriod((p) => ({ ...p, to: event.target.value }))} />}
        </Field>
      </div>

      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      {report?.truncated && <p className="banner banner-warn">{t("truncated")}</p>}

      {loading ? <DataTableSkeleton label={tc("loading")} /> : !report ? null : (
        <>
          <section className="flex flex-col gap-3" aria-labelledby="sold-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="sold-title" className="text-[16px] font-semibold text-text">{t("soldTitle")}</h2>
              {report.products.length > 1 && (
                <Field label={t("sortBy")}>
                  {(c) => (
                    <Select {...c} className="max-w-[220px]" value={sort} onChange={(event) => setSort(event.target.value as SalesSort)}>
                      <option value="amount">{t("sort.amount")}</option>
                      <option value="quantity">{t("sort.quantity")}</option>
                      <option value="margin">{t("sort.margin")}</option>
                    </Select>
                  )}
                </Field>
              )}
            </div>
            {report.products.length === 0 ? <EmptyState title={t("emptySold.title")} description={t("emptySold.body")} /> : (
              <>
                <DataTable columns={soldColumns} rows={sortSales(report.products, sort)} rowKey={(l) => l.productId ?? `${l.code}|${l.description}`} caption={t("soldTitle")} />
                <p className="text-right text-[14px] text-text" data-testid="sales-total">
                  {t("total")}: <strong className="tabular-nums">{money(report.totals.amount)}</strong>
                  {Number(report.totals.returnedAmount) > 0 && <span className="ml-2 text-text-3">{t("returnedTotal", { amount: money(report.totals.returnedAmount) })}</span>}
                </p>
                {report.totals.margin != null && (
                  <p className="text-right text-[13.5px] text-text-2" data-testid="sales-margin">
                    {t("marginTotal", { profit: money(report.totals.profit ?? "0"), margin: pct(report.totals.margin), amount: money(report.totals.costedAmount ?? "0") })}
                  </p>
                )}
                {(report.totals.belowCost ?? 0) > 0 && <p className="banner banner-warn">{t("belowCost", { count: report.totals.belowCost ?? 0 })}</p>}
              </>
            )}
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="idle-title">
            <div className="flex flex-col gap-1">
              <h2 id="idle-title" className="text-[16px] font-semibold text-text">{t("idleTitle")}</h2>
              <p className="text-[13px] text-text-3">{t("idleNote")}</p>
            </div>
            {report.idle.length === 0 ? <EmptyState title={t("emptyIdle.title")} description={t("emptyIdle.body")} /> : (
              <DataTable columns={idleColumns} rows={report.idle} rowKey={(p) => p.productId} caption={t("idleTitle")} />
            )}
          </section>
        </>
      )}
    </div>
  );
}
