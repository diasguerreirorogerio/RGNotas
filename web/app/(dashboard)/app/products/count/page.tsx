"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Download, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BarcodeScanButton, BarcodeScanner } from "@/components/ui/barcode-scanner";
import { Card } from "@/components/ui/card";
import { DataTableSkeleton } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { collectAll, companies as companiesApi, productFavorites } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { saveBlob } from "@/lib/download";
import { addToCount, countCsv, countNote, countRows, findByCode, setCount, type StockCount } from "@/lib/stock-count";
import type { Company, ProductFavorite } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

const draftKey = (companyId: string) => `rgnotas:stock-count:${companyId}`;

function readDraft(companyId: string): StockCount {
  try {
    const value = JSON.parse(localStorage.getItem(draftKey(companyId)) ?? "{}") as unknown;
    return value && typeof value === "object" ? (value as StockCount) : {};
  } catch {
    return {};
  }
}

/** Contagem de estoque: read each item with the barcode reader (or type the code), compare with the system and apply. */
export default function StockCountPage() {
  const t = useTranslations("Products.count");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const { can, fiscalEnvironment } = useAuth();
  const canEdit = can("nfe.documents.issue");
  const number = (value: number) => new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { maximumFractionDigits: 4 }).format(value);

  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [products, setProducts] = useState<ProductFavorite[] | null>(null);
  const [count, setCountState] = useState<StockCount>({});
  const [code, setCode] = useState("");
  const [last, setLast] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [applying, setApplying] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ applied: number; failed: string[] } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    collectAll((cursor) => companiesApi.list({ cursor, limit: 100 }, controller.signal))
      .then((list) => { setCompanies(list); if (list[0]) chooseCompany(list[0].id); })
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

  function chooseCompany(id: string) {
    setCompanyId(id);
    setProducts(null);
    setCountState(readDraft(id));
  }

  /** Every change is kept in this browser, so a long count survives a reload. */
  const update = (next: StockCount) => {
    setCountState(next);
    if (companyId) localStorage.setItem(draftKey(companyId), JSON.stringify(next));
  };

  const rows = useMemo(() => countRows(products ?? [], count), [products, count]);
  const changed = rows.filter((r) => r.difference !== 0 || r.system === null);

  function read(raw: string) {
    const product = findByCode(products ?? [], raw);
    if (!product) {
      setLast({ ok: false, text: t("notFound", { code: raw.trim() }) });
      return;
    }
    const next = addToCount(count, product.id, 1);
    update(next);
    setLast({ ok: true, text: t("added", { name: product.description, count: number(next[product.id]) }) });
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (code.trim()) read(code);
    setCode("");
    input.current?.focus();
  }

  async function apply() {
    setConfirming(false);
    const date = new Date().toLocaleDateString("pt-BR");
    const failed: string[] = [];
    let applied = 0;
    setApplying({ done: 0, total: changed.length });
    for (const row of changed) {
      try {
        await productFavorites.adjustStock(companyId, row.product.id, { quantity: row.counted, min: row.product.stockMin ?? null, note: countNote(date, row) });
        applied += 1;
      } catch (cause) {
        failed.push(`${row.product.description}: ${apiError(cause, t("applyFailed"))}`);
      }
      setApplying({ done: applied + failed.length, total: changed.length });
    }
    setApplying(null);
    setResult({ applied, failed });
    if (failed.length === 0) update({});
    setProducts(await productFavorites.list(companyId).catch(() => products ?? []));
  }

  const loading = companies === null || (companyId !== "" && products === null);
  const company = companies?.find((c) => c.id === companyId);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/app/products" className="btn btn-ghost w-fit"><ArrowLeft size={15} aria-hidden /> {t("back")}</Link>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={rows.length > 0 ? (
          <>
            <Button variant="secondary" onClick={() => saveBlob(new Blob([countCsv(rows)], { type: "text/csv;charset=utf-8" }), `contagem-${(company?.tradeName || company?.legalName || "empresa").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}.csv`)}>
              <Download size={16} aria-hidden /> {t("export")}
            </Button>
            {canEdit && <Button onClick={() => setConfirming(true)} disabled={changed.length === 0 || applying !== null}>{t("apply", { count: changed.length })}</Button>}
          </>
        ) : undefined}
      />

      {companies && companies.length > 1 && (
        <Field label={t("company")}>
          {(control) => (
            <Select {...control} value={companyId} onChange={(event) => chooseCompany(event.target.value)} className="sm:max-w-sm">
              {companies.map((c) => <option key={c.id} value={c.id}>{c.tradeName || c.legalName}</option>)}
            </Select>
          )}
        </Field>
      )}

      {error && <p role="alert" className="text-[13.5px] text-danger">{error}</p>}
      {result && (
        <Card className="p-4 text-[13.5px]" role="status">
          <p className="font-medium text-text">{t("applied", { count: result.applied })}</p>
          {result.failed.map((line) => <p key={line} className="text-danger">{line}</p>)}
        </Card>
      )}

      {loading ? (
        <DataTableSkeleton label={t("title")} />
      ) : (products ?? []).length === 0 ? (
        <EmptyState title={t("empty.title")} description={t("empty.body")} />
      ) : (
        <>
          <Card className="flex flex-col gap-3 p-4">
            <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <Field label={t("code")} hint={t("codeHint")} className="flex-1">
                {(control) => <Input {...control} ref={input} autoFocus value={code} onChange={(event) => setCode(event.target.value)} inputMode="text" autoComplete="off" maxLength={60} placeholder={t("codePlaceholder")} />}
              </Field>
              <div className="flex gap-2">
                <Button type="submit" variant="secondary"><ScanLine size={16} aria-hidden /> {t("read")}</Button>
                <BarcodeScanButton onClick={() => setScanning(true)} />
              </div>
            </form>
            {last && <p role="status" className={last.ok ? "text-[13.5px] text-text-2" : "text-[13.5px] text-danger"}>{last.text}</p>}
          </Card>

          {rows.length === 0 ? (
            <EmptyState title={t("none.title")} description={t("none.body")} />
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full text-[13.5px]">
                <caption className="sr-only">{t("tableLabel")}</caption>
                <thead className="text-left text-text-3">
                  <tr>
                    <th className="p-3 font-normal">{t("product")}</th>
                    <th className="p-3 text-right font-normal">{t("system")}</th>
                    <th className="p-3 text-right font-normal">{t("counted")}</th>
                    <th className="p-3 text-right font-normal">{t("difference")}</th>
                    <th className="p-3"><span className="sr-only">{t("remove")}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.product.id} className="border-t border-border">
                      <td className="p-3">
                        <p className="text-text">{row.product.description}</p>
                        <p className="text-[12.5px] text-text-3">{row.product.code}{row.product.gtin ? ` · ${row.product.gtin}` : ""} · {row.product.unit}</p>
                      </td>
                      <td className="p-3 text-right tabular-nums">{row.system === null ? <span className="text-text-3">{t("untracked")}</span> : number(row.system)}</td>
                      <td className="p-3 text-right">
                        <Input
                          type="number" min={0} step="any" inputMode="decimal"
                          aria-label={t("countedFor", { name: row.product.description })}
                          value={row.counted}
                          onChange={(event) => update(setCount(count, row.product.id, event.target.value === "" ? 0 : Number(event.target.value)))}
                          className="ml-auto w-28 text-right"
                        />
                      </td>
                      <td className={`p-3 text-right tabular-nums ${row.difference < 0 ? "text-danger" : row.difference > 0 ? "text-accent" : "text-text-3"}`}>
                        {row.difference > 0 ? "+" : ""}{number(row.difference)}
                      </td>
                      <td className="p-3 text-right">
                        <Button variant="ghost" size="sm" onClick={() => update(setCount(count, row.product.id, null))}>{t("remove")}</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          <p className="text-[13px] text-text-3">{t("hint")}</p>
        </>
      )}

      <BarcodeScanner open={scanning} continuous status={last?.text ?? null} onCode={read} onClose={() => { setScanning(false); input.current?.focus(); }} />

      <Modal open={confirming} onClose={() => setConfirming(false)} title={t("confirm.title")}>
        <div className="flex flex-col gap-4">
          <p className="text-[14px] text-text-2">{t("confirm.body", { count: changed.length })}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirming(false)}>{t("confirm.cancel")}</Button>
            <Button onClick={() => void apply()}>{t("confirm.ok")}</Button>
          </div>
        </div>
      </Modal>
      {applying && <p role="status" className="text-[13.5px] text-text-2">{t("applying", { done: applying.done, total: applying.total })}</p>}
    </div>
  );
}
