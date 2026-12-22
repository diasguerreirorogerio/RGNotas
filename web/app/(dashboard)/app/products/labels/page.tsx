"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Printer, Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTableSkeleton } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi, productFavorites } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { barRuns, labelBarcode, type LabelBarcode } from "@/lib/barcode-svg";
import type { Company, ProductFavorite } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const COPIES_MAX = 100;
const QUIET = 10;

/** The bars of a label as SVG: quiet zones on both sides and the code under the bars. */
function BarcodeSvg({ barcode, label }: { barcode: LabelBarcode; label: string }) {
  const width = barcode.modules.length + QUIET * 2;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${width} 62`} className="h-[54px] w-full" preserveAspectRatio="none">
      <rect x="0" y="0" width={width} height="62" fill="#fff" />
      {barRuns(barcode.modules).map(([x, w]) => <rect key={x} x={x + QUIET} y="2" width={w} height="46" fill="#000" />)}
      <text x={width / 2} y="59" textAnchor="middle" fontSize="10" fontFamily="monospace" fill="#000">{barcode.text}</text>
    </svg>
  );
}

/** Etiquetas de gôndola: price labels with the barcode, chosen from the catalog, printed on an A4 sheet. */
export default function ShelfLabelsPage() {
  const t = useTranslations("Products.labels");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { fiscalEnvironment } = useAuth();
  const money = (value: number) => new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { style: "currency", currency: "BRL" }).format(value);

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [products, setProducts] = useState<ProductFavorite[] | null>(null);
  const [copies, setCopies] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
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
    if (!companyId) return;
    const controller = new AbortController();
    productFavorites.list(companyId, controller.signal)
      .then((list) => { if (!controller.signal.aborted) { setProducts(list); setError(null); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setProducts([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const term = search.trim().toLowerCase();
  const shown = (products ?? []).filter((p) => !term || p.description.toLowerCase().includes(term) || p.code.toLowerCase().includes(term) || (p.gtin ?? "").includes(term));
  const labels = useMemo(() => (products ?? []).flatMap((p) => Array.from({ length: copies[p.id] ?? 0 }, (_, i) => ({ key: `${p.id}-${i}`, product: p, barcode: labelBarcode(p.gtin, p.code) }))), [products, copies]);
  const setCount = (id: string, value: number) => setCopies((current) => ({ ...current, [id]: Math.max(0, Math.min(COPIES_MAX, Math.floor(value) || 0)) }));
  const selectShown = () => setCopies((current) => ({ ...current, ...Object.fromEntries(shown.map((p) => [p.id, Math.max(1, current[p.id] ?? 0)])) }));

  const loading = companies === null || (companyId !== "" && products === null);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/app/products" className="btn btn-ghost w-fit print:hidden"><ArrowLeft size={15} aria-hidden /> {t("back")}</Link>
      <div className="print:hidden">
        <PageHeader title={t("title")} subtitle={t("subtitle")} actions={labels.length > 0 ? <Button onClick={() => window.print()}><Printer size={16} aria-hidden /> {t("print", { count: labels.length })}</Button> : undefined} />
      </div>

      <div className="flex flex-wrap items-end gap-4 print:hidden">
        {companies && companies.length > 1 && (
          <Field label={t("company")}>
            {(c) => (
              <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => { setProducts(null); setCopies({}); setCompanyId(event.target.value); }}>
                {companies.map((item) => <option key={item.id} value={item.id}>{item.tradeName || item.legalName}</option>)}
              </Select>
            )}
          </Field>
        )}
        <Field label={t("search")}>
          {(c) => <Input {...c} type="search" className="max-w-[320px]" value={search} onChange={(event) => setSearch(event.target.value)} />}
        </Field>
        {shown.length > 0 && <Button variant="secondary" onClick={selectShown}>{t("selectShown", { count: shown.length })}</Button>}
        {labels.length > 0 && <Button variant="ghost" onClick={() => setCopies({})}>{t("clear")}</Button>}
      </div>

      {error && <p role="alert" className="banner banner-danger print:hidden">{error}</p>}

      {loading ? <DataTableSkeleton label={t("loading")} /> : products && products.length === 0 ? (
        <EmptyState icon={Tags} title={t("empty.title")} description={t("empty.body")} />
      ) : (
        <ul className="flex max-h-[420px] flex-col divide-y divide-border overflow-y-auto rounded-lg border border-border print:hidden" aria-label={t("listLabel")}>
          {shown.map((p) => {
            const barcode = labelBarcode(p.gtin, p.code);
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[14px]">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-text">{p.description}</p>
                  <p className="text-[12.5px] text-text-3">{money(p.unitPrice)} · {barcode ? t(`kind.${barcode.kind}`, { code: barcode.text }) : t("kind.none")}</p>
                </div>
                <label className="flex items-center gap-2 text-[13px] text-text-2">
                  {t("copies")}
                  <input type="number" min={0} max={COPIES_MAX} className="field w-[76px] text-center tabular-nums" aria-label={t("copiesFor", { name: p.description })} value={copies[p.id] ?? 0} onChange={(event) => setCount(p.id, Number(event.target.value))} />
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {labels.length > 0 && (
        <section className="print-sheet grid grid-cols-2 gap-2 bg-white p-2 sm:grid-cols-3 print:grid-cols-3" aria-label={t("sheetLabel")} data-testid="labels-sheet">
          {labels.map(({ key, product, barcode }) => (
            <article key={key} className="flex h-[38mm] flex-col justify-between overflow-hidden rounded border border-dashed border-neutral-400 p-2 text-black [break-inside:avoid]">
              <p className="line-clamp-2 text-[11px] font-medium leading-tight">{product.description}</p>
              <p className="text-[22px] font-bold leading-none tabular-nums">{money(product.unitPrice)}<span className="ml-1 text-[10px] font-normal">/ {product.unit || "UN"}</span></p>
              {barcode ? <BarcodeSvg barcode={barcode} label={t("barcodeOf", { name: product.description, code: barcode.text })} /> : <p className="text-[10px]">{product.code}</p>}
            </article>
          ))}
        </section>
      )}
      {labels.length > 0 && <p className="text-[12.5px] text-text-4 print:hidden">{t("printHint")}</p>}
    </div>
  );
}
