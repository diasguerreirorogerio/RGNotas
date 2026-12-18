"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi, productFavorites } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { saveBlob } from "@/lib/download";
import { brDate, defaultInventoryDate, inventoryFileName, inventoryXlsx } from "@/lib/inventory";
import { formatQuantity } from "@/lib/stock";
import type { Company, Inventory, InventoryLine } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/** The stock on hand at the end of a day, valued at cost: the inventory the accountant asks for on 31/12. */
export default function InventoryPage() {
  const t = useTranslations("Products.inventory");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { fiscalEnvironment } = useAuth();
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const money = (value: number) => new Intl.NumberFormat(tag, { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);
  const when = (value: string) => new Intl.DateTimeFormat(tag, { dateStyle: "short", timeStyle: "short" }).format(new Date(value));

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [date, setDate] = useState(() => defaultInventoryDate());
  const [loaded, setLoaded] = useState<{ key: string; inventory: Inventory } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => current || list[0]?.id || ""); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCompanies([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalEnvironment]);

  useEffect(() => {
    if (!companyId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const controller = new AbortController();
    const key = `${companyId}|${date}`;
    productFavorites.inventory(companyId, date, controller.signal)
      .then((result) => { if (!controller.signal.aborted) { setLoaded({ key, inventory: result }); setError(null); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setLoaded({ key, inventory: { date, asOf: new Date().toISOString(), lines: [], totalValue: 0, withoutCost: 0, negative: 0 } }); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, date]);

  const inventory = loaded?.key === `${companyId}|${date}` ? loaded.inventory : null;
  const company = companies?.find((c) => c.id === companyId);
  const companyName = company?.tradeName || company?.legalName || "";
  const columns: Column<InventoryLine>[] = [
    { id: "code", header: t("columns.code"), hideOnMobile: true, cell: (l) => <span className="font-mono text-[13px] text-text-3">{l.code || "—"}</span> },
    { id: "description", header: t("columns.description"), primary: true, cell: (l) => <span className="font-medium text-text">{l.description}</span> },
    { id: "quantity", header: t("columns.quantity"), align: "right" as const, cell: (l) => <span className={`text-[13px] tabular-nums ${l.quantity < 0 ? "text-danger" : "text-text-2"}`}>{formatQuantity(l.quantity, locale)} {l.unit}</span> },
    { id: "unitCost", header: t("columns.unitCost"), align: "right" as const, cell: (l) => <span className="text-[13px] tabular-nums text-text-2">{l.unitCost === null ? <span className="text-warn">{t("noCost")}</span> : money(l.unitCost)}</span> },
    { id: "total", header: t("columns.total"), align: "right" as const, cell: (l) => <span className="text-[13px] tabular-nums text-text">{l.total === null ? "—" : money(l.total)}</span> },
  ];
  const loading = companies === null || (companyId !== "" && inventory === null);
  const partial = inventory !== null && new Date(inventory.asOf).getTime() < new Date(`${inventory.date}T00:00:00-03:00`).getTime() + 24 * 3600 * 1000;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/app/products" className="btn btn-ghost w-fit print:hidden"><ArrowLeft size={15} aria-hidden /> {t("back")}</Link>
      <div className="print:hidden">
        <PageHeader
          title={t("title")}
          subtitle={t("subtitle")}
          actions={inventory && inventory.lines.length > 0 ? (
            <>
              <Button variant="secondary" onClick={() => saveBlob(inventoryXlsx(inventory, companyName), inventoryFileName(companyName, inventory.date))}><Download size={16} aria-hidden /> {t("download")}</Button>
              <Button onClick={() => window.print()}><Printer size={16} aria-hidden /> {t("print")}</Button>
            </>
          ) : undefined}
        />
      </div>

      <div className="flex flex-wrap gap-4 print:hidden">
        {companies && companies.length > 1 && (
          <Field label={t("company")}>
            {(c) => (
              <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => setCompanyId(event.target.value)}>
                {companies.map((item) => <option key={item.id} value={item.id}>{item.tradeName || item.legalName}</option>)}
              </Select>
            )}
          </Field>
        )}
        <Field label={t("date")}>
          {(c) => <input {...c} type="date" className="field max-w-[200px]" value={date} onChange={(event) => setDate(event.target.value)} />}
        </Field>
      </div>

      {error && <p role="alert" className="banner banner-danger print:hidden">{error}</p>}
      {inventory && partial && <p role="status" className="banner banner-info print:hidden">{t("partial", { when: when(inventory.asOf) })}</p>}
      {inventory && inventory.withoutCost > 0 && <p className="banner banner-warn print:hidden">{t("withoutCost", { count: inventory.withoutCost })}</p>}
      {inventory && inventory.negative > 0 && <p className="banner banner-warn print:hidden">{t("negative", { count: inventory.negative })}</p>}

      {loading ? <DataTableSkeleton label={tc("loading")} /> : !inventory || inventory.lines.length === 0 ? (
        <EmptyState title={t("empty.title")} description={t("empty.body")} />
      ) : (
        <section className="print-sheet flex flex-col gap-4 rounded-lg bg-surface p-4" data-testid="inventory-sheet">
          <header className="flex flex-col gap-1">
            <h2 className="text-[16px] font-semibold text-text">{t("sheetTitle", { company: companyName, date: brDate(inventory.date) })}</h2>
            <p className="text-[12.5px] text-text-3">{t("sheetNote")}</p>
          </header>
          <DataTable columns={columns} rows={inventory.lines} rowKey={(l) => l.productId} caption={t("title")} />
          <p className="text-right text-[15px] text-text" data-testid="inventory-total">{t("total")}: <strong className="tabular-nums">{money(inventory.totalValue)}</strong></p>
        </section>
      )}
    </div>
  );
}
