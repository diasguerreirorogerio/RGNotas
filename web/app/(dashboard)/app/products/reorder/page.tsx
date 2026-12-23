"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Download, MessageCircle, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTableSkeleton } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi, productFavorites } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { saveBlob } from "@/lib/download";
import { defaultSalesPeriod, productSales } from "@/lib/product-sales";
import { buildReorder, reorderCsv, reorderText, type ReorderLine } from "@/lib/reorder";
import { parseQuantity } from "@/lib/stock";
import type { Company } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";
import { whatsappUrl } from "@/lib/whatsapp";

const PERIOD_DAYS = 30;
const COVER_OPTIONS = [7, 15, 30, 45, 60];

/** Pedido de compra: the tracked products below the minimum or about to run out, with a suggested quantity. */
export default function ReorderPage() {
  const t = useTranslations("Products.reorder");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { fiscalEnvironment } = useAuth();
  const tag = locale === "pt" ? "pt-BR" : "en-US";
  const number = (value: number) => new Intl.NumberFormat(tag, { maximumFractionDigits: 2 }).format(value);
  const money = (value: number) => new Intl.NumberFormat(tag, { style: "currency", currency: "BRL" }).format(value);

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [cover, setCover] = useState(15);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{ key: string; products: Parameters<typeof buildReorder>[0]; sales: Parameters<typeof buildReorder>[1] } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); if (list[0]) setCompanyId(list[0].id); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCompanies([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the environment changes
  }, [fiscalEnvironment]);

  useEffect(() => {
    if (!companyId) return;
    const controller = new AbortController();
    Promise.all([
      productFavorites.list(companyId, controller.signal),
      productSales.get(companyId, defaultSalesPeriod(), controller.signal).then((r) => r.products).catch(() => []),
    ])
      .then(([products, sales]) => { if (!controller.signal.aborted) { setData({ key: companyId, products, sales }); setError(null); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setData({ key: companyId, products: [], sales: [] }); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts change with the language, not with the data
  }, [companyId]);

  const lines: ReorderLine[] | null = useMemo(
    () => (data && data.key === companyId ? buildReorder(data.products, data.sales, PERIOD_DAYS, cover) : null),
    [data, companyId, cover],
  );
  /** What the person typed over the suggestion; a new company or a new number of days starts over. */
  const valueOf = (l: ReorderLine) => quantities[l.productId] ?? String(l.suggested);

  const company = companies?.find((c) => c.id === companyId);
  const companyName = company?.tradeName || company?.legalName || "";
  const ordered = useMemo(
    () => (lines ?? []).map((l) => { const q = parseQuantity(valueOf(l)); return { ...l, quantity: q !== null && !Number.isNaN(q) ? q : 0 }; }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- valueOf reads only quantities
    [lines, quantities],
  );
  const toBuy = ordered.filter((l) => l.quantity > 0);
  const total = toBuy.reduce((sum, l) => sum + (l.costPrice ?? 0) * l.quantity, 0);
  const text = reorderText(companyName, toBuy, note);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/app/products" className="btn btn-ghost w-fit print:hidden"><ArrowLeft size={15} aria-hidden /> {t("back")}</Link>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle", { days: PERIOD_DAYS })}
        actions={toBuy.length > 0 ? (
          <span className="flex flex-wrap gap-2 print:hidden">
            <a className="btn btn-secondary" href={whatsappUrl(null, text)} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} aria-hidden /> {t("whatsapp")}</a>
            <Button variant="secondary" onClick={() => window.print()}><Printer size={16} aria-hidden /> {t("print")}</Button>
            <Button variant="secondary" onClick={() => saveBlob(new Blob([reorderCsv(toBuy)], { type: "text/csv;charset=utf-8" }), `pedido-de-compra-${new Date().toISOString().slice(0, 10)}.csv`)}><Download size={16} aria-hidden /> {t("csv")}</Button>
          </span>
        ) : undefined}
      />

      <div className="flex flex-wrap items-end gap-4 print:hidden">
        {companies && companies.length > 1 && (
          <Field label={t("company")}>
            {(c) => (
              <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => { setCompanyId(event.target.value); setQuantities({}); }}>
                {companies.map((item) => <option key={item.id} value={item.id}>{item.tradeName || item.legalName}</option>)}
              </Select>
            )}
          </Field>
        )}
        <Field label={t("cover")}>
          {(c) => (
            <Select {...c} className="max-w-[200px]" value={String(cover)} onChange={(event) => { setCover(Number(event.target.value)); setQuantities({}); }}>
              {COVER_OPTIONS.map((d) => <option key={d} value={d}>{t("coverDays", { days: d })}</option>)}
            </Select>
          )}
        </Field>
      </div>

      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      <h2 className="hidden text-[18px] font-semibold print:block">{t("printTitle", { company: companyName, date: new Date().toLocaleDateString(tag) })}</h2>

      {lines === null ? <DataTableSkeleton label={tc("loading")} /> : lines.length === 0 ? (
        <EmptyState title={t("empty.title")} description={t("empty.body")} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-[12px] border border-border bg-surface">
            <table className="w-full text-[13.5px]">
              <caption className="sr-only">{t("title")}</caption>
              <thead className="text-left text-[12.5px] text-text-3">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("columns.product")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("columns.stock")}</th>
                  <th className="px-3 py-2 text-right font-medium print:hidden">{t("columns.min")}</th>
                  <th className="px-3 py-2 text-right font-medium print:hidden">{t("columns.daily")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("columns.quantity")}</th>
                  <th className="px-4 py-2 text-right font-medium">{t("columns.cost")}</th>
                </tr>
              </thead>
              <tbody>
                {ordered.map((l) => (
                  <tr key={l.productId} className={`border-t border-border ${l.quantity === 0 ? "print:hidden" : ""}`}>
                    <td className="px-4 py-2">
                      <span className="flex flex-col">
                        <span className="text-text">{l.description}</span>
                        {l.code && <span className="font-mono text-[12px] text-text-3">{l.code}</span>}
                      </span>
                    </td>
                    <td className={`px-3 py-2 text-right tabular-nums ${l.stockMin !== null && l.stock <= l.stockMin ? "text-danger" : "text-text-2"}`}>{number(l.stock)} {l.unit}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-text-3 print:hidden">{l.stockMin === null ? "—" : number(l.stockMin)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-text-3 print:hidden">{number(l.dailySales)}</td>
                    <td className="px-3 py-2 text-right">
                      <input
                        aria-label={t("quantityFor", { name: l.description })}
                        inputMode="decimal"
                        className="field ml-auto w-[96px] text-right print:border-0"
                        value={valueOf(l)}
                        onChange={(event) => setQuantities((q) => ({ ...q, [l.productId]: event.target.value }))}
                      />
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-text-2">{l.costPrice === null || l.quantity === 0 ? "—" : money(l.costPrice * l.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-right text-[14px] text-text" data-testid="reorder-total">
            {t("total", { count: toBuy.length, amount: money(total) })}
          </p>
          <Field label={t("note")}>
            {(c) => <textarea {...c} rows={2} className="field" maxLength={500} placeholder={t("notePlaceholder")} value={note} onChange={(event) => setNote(event.target.value)} />}
          </Field>
          {note.trim() && <p className="hidden whitespace-pre-line print:block">{note.trim()}</p>}
          <p className="text-[13px] text-text-3 print:hidden">{t("how")}</p>
        </>
      )}
    </div>
  );
}
