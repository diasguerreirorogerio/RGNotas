"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { BarChart3, Boxes, Download, FileCode2, Inbox, Package, Upload, ClipboardList, ScanLine, Tags, ShoppingBasket } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableSkeleton, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { BarcodeScanButton, BarcodeScanner } from "@/components/ui/barcode-scanner";
import { Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { ProductImportModal } from "@/components/products/product-import-modal";
import { PricingModal } from "@/components/products/pricing-modal";
import { PriceRulesModal } from "@/components/products/price-rules-modal";
import { StockModal } from "@/components/products/stock-modal";
import { KitModal } from "@/components/products/kit-modal";
import { VariantsModal } from "@/components/products/variants-modal";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi, priceRules, productFavorites, productStructure } from "@/lib/api";
import type { PriceRule } from "@/lib/price-rules";
import { useAuth } from "@/lib/auth";
import { saveBlob } from "@/lib/download";
import { productCatalogXlsx } from "@/lib/product-catalog";
import { importLocalProducts, filterProducts } from "@/lib/nfe-products";
import { maskNcm } from "@/lib/nfe-form";
import { marginPercent } from "@/lib/pricing";
import { formatQuantity, isLowStock } from "@/lib/stock";
import { EMPTY_STRUCTURE, hasVariants, isKit, isKitPart, kitItemsOf, variantOf } from "@/lib/product-structure";
import type { KitComponent, ProductStructure } from "@/lib/product-structure";
import type { Company, ProductFavorite, ProductImportResult } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/** The products saved for NF-e and NFC-e items, by company. Here the person looks for one or removes it. */
export default function ProductsPage() {
  const t = useTranslations("Products");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { can, fiscalEnvironment } = useAuth();
  const canEdit = can("nfe.documents.issue");
  const money = (value: number) => new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);
  const percent = (value: number) => new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { maximumFractionDigits: 1 }).format(value);

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [rows, setRows] = useState<ProductFavorite[] | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<ProductFavorite | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState<"sheet" | "xml" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stockOf, setStockOf] = useState<ProductFavorite | null>(null);
  const [onlyLow, setOnlyLow] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [pricingOf, setPricingOf] = useState<ProductFavorite | null>(null);
  const [rulesOf, setRulesOf] = useState<ProductFavorite | null>(null);
  const [rules, setRules] = useState<Map<string, PriceRule>>(new Map());
  const [structure, setStructure] = useState<ProductStructure>(EMPTY_STRUCTURE);
  const [variantsOf, setVariantsOf] = useState<ProductFavorite | null>(null);
  const [kitOf, setKitOf] = useState<ProductFavorite | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); setCompanyId((current) => current || list[0]?.id || ""); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setCompanies([]); setError(apiError(cause, t("loadFailed"))); } });
    return () => controller.abort();
    // The companies belong to the environment in use: reload when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalEnvironment]);

  useEffect(() => {
    if (!companyId) return;
    const controller = new AbortController();
    void (async () => {
      try { await importLocalProducts(companyId); } catch { /* kept in the browser: tried again next time */ }
      try {
        const list = await productFavorites.list(companyId, controller.signal);
        if (!controller.signal.aborted) { setRows(list); setError(null); }
      } catch (cause) { if (!controller.signal.aborted) { setRows([]); setError(apiError(cause, t("loadFailed"))); } }
      await loadStructure(controller.signal);
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  /** Which products are variations or kits; without it the list still works, only without the marks. */
  async function loadStructure(signal?: AbortSignal) {
    try {
      const next = await productStructure.get(companyId, signal);
      if (!signal?.aborted) setStructure(next ?? EMPTY_STRUCTURE);
    } catch { if (!signal?.aborted) setStructure(EMPTY_STRUCTURE); }
  }

  async function variantsSaved(count: number) {
    const name = variantsOf?.description ?? "";
    setVariantsOf(null);
    setNotice(t("variants.saved", { count, name }));
    try { setRows(await productFavorites.list(companyId)); setError(null); }
    catch (cause) { setError(apiError(cause, t("loadFailed"))); }
    await loadStructure();
  }

  function kitSaved(items: KitComponent[]) {
    if (!kitOf) return;
    const id = kitOf.id;
    setStructure((current) => ({ ...current, kits: [...current.kits.filter((item) => item.kitId !== id), ...items] }));
    setNotice(items.length > 0 ? t("kit.saved", { name: kitOf.description, count: items.length }) : t("kit.cleared", { name: kitOf.description }));
    setKitOf(null);
  }

  async function imported(result: ProductImportResult) {
    setImporting(null);
    setNotice(t("import.done", { created: result.totals.created, updated: result.totals.updated }));
    try { setRows(await productFavorites.list(companyId)); setError(null); }
    catch (cause) { setError(apiError(cause, t("loadFailed"))); }
  }

  function exportCatalog() {
    const company = companies?.find((c) => c.id === companyId);
    const name = (company?.tradeName || company?.legalName || "empresa").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
    saveBlob(productCatalogXlsx(rows ?? []), `produtos-${name}.xlsx`);
  }

  function stockSaved(product: ProductFavorite) {
    setRows((current) => (current ?? []).map((row) => (row.id === product.id ? product : row)));
    setStockOf(null);
    setNotice(t("stock.saved", { name: product.description }));
  }

  // The atacado and promotion rules of the company's products; a failure only hides the marks.
  useEffect(() => {
    if (!companyId) return;
    const controller = new AbortController();
    priceRules.list(companyId, controller.signal)
      .then((list) => { if (!controller.signal.aborted) setRules(new Map(list.map((rule) => [rule.productId, rule]))); })
      .catch(() => { if (!controller.signal.aborted) setRules(new Map()); });
    return () => controller.abort();
  }, [companyId]);

  function rulesSaved(productId: string, rule: PriceRule | null) {
    setRules((current) => { const next = new Map(current); if (rule) next.set(productId, rule); else next.delete(productId); return next; });
    const name = rulesOf?.description ?? "";
    setRulesOf(null);
    setNotice(rule ? t("priceRules.saved", { name }) : t("priceRules.removed", { name }));
  }

  function pricingSaved(product: ProductFavorite) {
    setRows((current) => (current ?? []).map((row) => (row.id === product.id ? product : row)));
    setPricingOf(null);
    setNotice(t("pricing.saved", { name: product.description }));
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    try {
      await productFavorites.remove(companyId, removing.id);
      setRows((current) => (current ?? []).filter((row) => row.id !== removing.id));
      setRemoving(null);
    } catch (cause) { setError(apiError(cause, t("remove.failed"))); setRemoving(null); }
    finally { setBusy(false); }
  }

  const columns: Column<ProductFavorite>[] = [
    {
      id: "description", header: t("columns.description"), primary: true,
      cell: (p) => {
        const variant = variantOf(structure, p.id);
        const parts = kitItemsOf(structure, p.id).length;
        return (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-medium text-text">{p.description}</span>
            {variant && <Badge variant="gray">{t("variants.badge")}</Badge>}
            {parts > 0 && <Badge variant="info">{t("kit.badge", { count: parts })}</Badge>}
          </span>
        );
      },
    },
    { id: "code", header: t("columns.code"), hideOnMobile: true, cell: (p) => <span className="font-mono text-[13px] text-text-3">{p.code || "—"}</span> },
    { id: "ncm", header: t("columns.ncm"), hideOnMobile: true, cell: (p) => <span className="font-mono text-[13px] tabular-nums text-text-2">{maskNcm(p.ncm)}</span> },
    { id: "unitPrice", header: t("columns.unitPrice"), cell: (p) => <span className="text-[13px] tabular-nums text-text-2">{money(p.unitPrice)} / {p.unit}</span> },
    { id: "cost", header: t("columns.cost"), hideOnMobile: true, cell: (p) => <span className="text-[13px] tabular-nums text-text-2">{p.costPrice == null ? <span className="text-text-3">{t("pricing.unknown")}</span> : money(p.costPrice)}</span> },
    {
      id: "margin", header: t("columns.margin"), hideOnMobile: true,
      cell: (p) => {
        const margin = marginPercent(p);
        if (margin === null) return <span className="text-text-3">{t("pricing.unknown")}</span>;
        return <span className="inline-flex items-center gap-2 text-[13px] tabular-nums text-text-2">{percent(margin)}%{margin < 0 && <Badge variant="warn">{t("pricing.belowCost")}</Badge>}</span>;
      },
    },
    {
      id: "stock", header: t("columns.stock"),
      cell: (p) => p.stockQuantity == null ? <span className="text-text-3">{t("stock.notTracked")}</span> : (
        <span className="inline-flex items-center gap-2 text-[13px] tabular-nums text-text-2">
          {formatQuantity(p.stockQuantity, locale)} {p.unit}
          {isLowStock(p) && <Badge variant="warn">{t("stock.low")}</Badge>}
        </span>
      ),
    },
    {
      id: "actions", header: t("columns.actions"), action: true, align: "right" as const,
      cell: (p: ProductFavorite) => (
        <span className="inline-flex gap-1">
          {canEdit && <Button variant="ghost" onClick={() => setPricingOf(p)} aria-label={t("pricing.open", { name: p.description })}>{t("pricing.button")}</Button>}
          {canEdit && <Button variant="ghost" onClick={() => setRulesOf(p)} aria-label={t("priceRules.open", { name: p.description })}>{rules.has(p.id) ? t("priceRules.buttonSet") : t("priceRules.button")}</Button>}
          <Button variant="ghost" onClick={() => setStockOf(p)} aria-label={t("stock.open", { name: p.description })}>{t("stock.button")}</Button>
          {canEdit && !variantOf(structure, p.id) && !isKit(structure, p.id) && <Button variant="ghost" onClick={() => setVariantsOf(p)} aria-label={t("variants.open", { name: p.description })}>{t("variants.button")}</Button>}
          {canEdit && !hasVariants(structure, p.id) && !isKitPart(structure, p.id) && <Button variant="ghost" onClick={() => setKitOf(p)} aria-label={t("kit.open", { name: p.description })}>{t("kit.button")}</Button>}
          {canEdit && <Button variant="ghost" onClick={() => setRemoving(p)} aria-label={t("remove.open", { name: p.description })}>{tc("delete")}</Button>}
        </span>
      ),
    },
  ];

  const lowCount = (rows ?? []).filter(isLowStock).length;
  const shown = filterProducts(onlyLow ? (rows ?? []).filter(isLowStock) : rows ?? [], search);
  const loading = companies === null || (companyId !== "" && rows === null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={companyId ? (
          <>
            {rows && rows.length > 0 && <Button variant="secondary" onClick={exportCatalog}><Download size={16} aria-hidden /> {t("export")}</Button>}
            <Link href="/app/products/inventory" className="btn btn-secondary"><ClipboardList size={16} aria-hidden /> {t("inventory.open")}</Link>
            <Link href="/app/products/count" className="btn btn-secondary"><ScanLine size={16} aria-hidden /> {t("count.open")}</Link>
            <Link href="/app/products/reorder" className="btn btn-secondary"><ShoppingBasket size={16} aria-hidden /> {t("reorder.open")}</Link>
            <Link href="/app/products/labels" className="btn btn-secondary"><Tags size={16} aria-hidden /> {t("labels.open")}</Link>
            <Link href="/app/products/purchases" className="btn btn-secondary"><Inbox size={16} aria-hidden /> {t("purchases.open")}</Link>
            <Link href="/app/products/sales" className="btn btn-secondary"><BarChart3 size={16} aria-hidden /> {t("sales.open")}</Link>
            {canEdit && <Button variant="secondary" onClick={() => { setNotice(null); setImporting("xml"); }}><FileCode2 size={16} aria-hidden /> {t("importXml.open")}</Button>}
            {canEdit && <Button onClick={() => { setNotice(null); setImporting("sheet"); }}><Upload size={16} aria-hidden /> {t("import.open")}</Button>}
          </>
        ) : undefined}
      />

      {companies && companies.length > 1 && (
        <Field label={t("company")}>
          {(c) => (
            <Select {...c} className="max-w-[420px]" value={companyId} onChange={(event) => { setRows(null); setNotice(null); setOnlyLow(false); setCompanyId(event.target.value); }}>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}
            </Select>
          )}
        </Field>
      )}

      <Field label={t("search.label")}>
        {(c) => (
          <div className="flex max-w-[520px] gap-2">
            <input {...c} type="search" className="field max-w-[420px]" placeholder={t("search.placeholder")} value={search} onChange={(event) => setSearch(event.target.value)} autoComplete="off" spellCheck={false} />
            <BarcodeScanButton onClick={() => setScanning(true)} />
          </div>
        )}
      </Field>

      {error && <p role="alert" className="banner banner-danger">{error}</p>}
      {notice && <p role="status" className="banner banner-ok">{notice}</p>}
      {(lowCount > 0 || onlyLow) && (
        <div className="banner banner-warn flex flex-wrap items-center justify-between gap-3" data-testid="low-stock">
          <span className="inline-flex items-center gap-2"><Boxes size={16} aria-hidden /> {t("stock.lowBanner", { count: lowCount })}</span>
          <Button variant="secondary" onClick={() => setOnlyLow((value) => !value)}>{onlyLow ? t("stock.showAll") : t("stock.onlyLow")}</Button>
        </div>
      )}

      {loading ? <DataTableSkeleton label={tc("loading")} /> : shown.length === 0 ? (
        <EmptyState
          icon={Package}
          title={search ? t("empty.noMatch") : t("empty.title")}
          description={search ? undefined : t("empty.body")}
          action={search ? undefined : <Link href="/app/nfe/new" className="btn">{t("empty.action")}</Link>}
        />
      ) : (
        <DataTable columns={columns} rows={shown} rowKey={(p) => p.id} caption={t("title")} />
      )}

      {canEdit && companyId && <ProductImportModal key={importing ?? "closed"} open={importing !== null} mode={importing ?? "sheet"} companyId={companyId} onClose={() => setImporting(null)} onSaved={(result) => void imported(result)} />}

      <BarcodeScanner open={scanning} onCode={(code) => { setOnlyLow(false); setSearch(code); }} onClose={() => setScanning(false)} />
      {rulesOf && <PriceRulesModal companyId={companyId} product={rulesOf} rule={rules.get(rulesOf.id)} onClose={() => setRulesOf(null)} onSaved={rulesSaved} />}
      {pricingOf && <PricingModal companyId={companyId} product={pricingOf} onClose={() => setPricingOf(null)} onSaved={pricingSaved} />}

      {variantsOf && <VariantsModal companyId={companyId} product={variantsOf} onClose={() => setVariantsOf(null)} onSaved={(count) => void variantsSaved(count)} />}

      {kitOf && <KitModal companyId={companyId} product={kitOf} products={rows ?? []} structure={structure} onClose={() => setKitOf(null)} onSaved={kitSaved} />}

      {stockOf && <StockModal companyId={companyId} product={stockOf} canEdit={canEdit} onClose={() => setStockOf(null)} onSaved={stockSaved} />}

      <Modal open={removing !== null} onClose={() => setRemoving(null)} title={t("remove.title")}>
        <div className="flex flex-col gap-4">
          <p className="text-[14px] text-text-2">{t("remove.body", { name: removing?.description ?? "" })}</p>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="ghost" onClick={() => setRemoving(null)}>{tc("cancel")}</Button>
            <Button variant="danger" onClick={() => void remove()} loading={busy}>{t("remove.confirm")}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
