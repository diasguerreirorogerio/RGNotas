"use client";

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FileCode2, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { formatQuantity } from "@/lib/stock";
import { productFavorites } from "@/lib/api";
import { saveBlob } from "@/lib/download";
import { productTemplateXlsx } from "@/lib/product-catalog";
import type { ProductImportResult, ProductImportRow } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/** Rows listed in the preview; the totals still count all of them. */
const SHOWN_ROWS = 50;
const MARKUP_MAX = 1000;

interface ProductImportModalProps {
  open: boolean;
  companyId: string;
  /** A spreadsheet of the catalog, or the XML of NF-e bought from suppliers. */
  mode?: "sheet" | "xml";
  onClose: () => void;
  /** Called after the products were saved, to reload the list. */
  onSaved: (result: ProductImportResult) => void;
  /** A purchase note already kept by RGNotas (no file to pick): `send` previews or saves its items. */
  source?: { label: string; send: (markupPercent: number, dryRun: boolean, addToStock: boolean) => Promise<ProductImportResult> };
}

/** Products from a spreadsheet or from purchase XMLs: the files are checked first (nothing saved), then the person confirms. */
export function ProductImportModal({ open, companyId, mode = "sheet", onClose, onSaved, source }: ProductImportModalProps) {
  const t = useTranslations("Products.import");
  const tx = useTranslations("Products.importXml");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const xml = mode === "xml" || source !== undefined;
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [markup, setMarkup] = useState("");
  const [addToStock, setAddToStock] = useState(false);
  const [preview, setPreview] = useState<ProductImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const money = (value: number) => new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);

  const markupValue = (() => {
    const value = Number(markup.replace(",", ".").trim() || "0");
    return Number.isFinite(value) && value >= 0 && value <= MARKUP_MAX ? value : null;
  })();

  const send = (chosen: File[], dryRun: boolean) =>
    source ? source.send(markupValue ?? 0, dryRun, addToStock) : xml ? productFavorites.importXml(companyId, chosen, markupValue ?? 0, dryRun, addToStock) : productFavorites.importSheet(companyId, chosen[0]!, dryRun);

  function close() {
    setFiles([]); setPreview(null); setError(null); setMarkup(""); setAddToStock(false);
    onClose();
  }

  async function check(chosen: File[]) {
    if ((chosen.length === 0 && !source) || markupValue === null) return;
    setFiles(chosen); setPreview(null); setError(null); setChecking(true);
    try { setPreview(await send(chosen, true)); }
    catch (cause) { setError(apiError(cause, t("checkFailed"))); }
    finally { setChecking(false); }
  }

  async function save() {
    if (files.length === 0 && !source) return;
    setSaving(true); setError(null);
    try {
      const result = await send(files, false);
      setFiles([]); setPreview(null); setMarkup("");
      onSaved(result);
    } catch (cause) { setError(apiError(cause, t("saveFailed"))); }
    finally { setSaving(false); }
  }

  const where = (row: ProductImportRow) => (row.source ? tx("item", { file: row.source.file, item: row.source.item }) : t("line", { line: row.line }));
  const problem = (row: ProductImportRow) => row.errors.map((e) => t(`errors.${e.code}`, { field: t(`fields.${e.field}`) })).join("; ");
  const toSave = preview ? preview.totals.created + preview.totals.updated : 0;
  const problems = preview?.rows.filter((row) => row.status === "invalid") ?? [];
  const kept = preview?.rows.filter((row) => row.status === "created" || row.status === "updated") ?? [];
  const fileWarnings = (preview?.files ?? []).filter((file) => file.error !== null || file.otherRecipient);

  return (
    <Modal open={open} onClose={close} title={xml ? tx("title") : t("title")} wide>
      <div className="flex flex-col gap-4 text-[14px] text-text-2">
        {xml ? (
          <>
            <p>{tx("intro")}</p>
            <ul className="list-disc pl-5 text-[13px]">
              <li>{tx("fields")}</li>
              <li>{tx("substitution")}</li>
              <li>{t("rules")}</li>
            </ul>
            <Field label={tx("markup")} hint={tx("markupHint")} error={markupValue === null ? tx("markupInvalid") : undefined} optionalLabel={tx("optional")}>
              {(c) => <Input {...c} className="max-w-[160px]" inputMode="decimal" placeholder="0" value={markup} onChange={(event) => setMarkup(event.target.value.replace(/[^\d.,]/g, ""))} onBlur={() => { if (files.length > 0 || (source && preview)) void check(files); }} />}
            </Field>
            <div className="flex flex-col gap-1">
              <label className="flex items-center gap-2 text-text">
                <input type="checkbox" checked={addToStock} onChange={(event) => { setAddToStock(event.target.checked); setPreview(null); setFiles([]); }} />
                {tx("addToStock")}
              </label>
              <p className="text-[13px] text-text-3">{tx("addToStockHint")}</p>
            </div>
          </>
        ) : (
          <>
            <p>{t("intro")}</p>
            <ul className="list-disc pl-5 text-[13px]">
              <li>{t("required")}</li>
              <li>{t("optional")}</li>
              <li>{t("rules")}</li>
            </ul>
          </>
        )}
        {source ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="secondary" onClick={() => void check([])} loading={checking} disabled={saving || markupValue === null}>
              <FileCode2 size={16} aria-hidden /> {tx("checkSource")}
            </Button>
            <span className="text-[13px] text-text-3">{source.label}</span>
          </div>
        ) : (
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" onClick={() => input.current?.click()} loading={checking} disabled={saving || markupValue === null}>
            {xml ? <FileCode2 size={16} aria-hidden /> : <FileSpreadsheet size={16} aria-hidden />} {files.length > 0 ? t("pickOther") : xml ? tx("pick") : t("pick")}
          </Button>
          {!xml && <Button variant="ghost" onClick={() => saveBlob(productTemplateXlsx(), "modelo-produtos.xlsx")}>{t("template")}</Button>}
          <input
            ref={input} type="file" accept={xml ? ".xml,text/xml,application/xml" : ".csv,.xlsx"} multiple={xml} className="sr-only" tabIndex={-1}
            aria-label={xml ? tx("pick") : t("pick")} data-testid={xml ? "product-xml-input" : "product-sheet-input"}
            onChange={(event) => { void check(Array.from(event.target.files ?? [])); event.target.value = ""; }}
          />
        </div>
        )}
        {files.length === 1 && <p className="text-[13px] text-text-3">{t("file", { name: files[0]!.name })}</p>}
        {files.length > 1 && <p className="text-[13px] text-text-3">{tx("files", { count: files.length })}</p>}

        {error && <p role="alert" className="banner banner-danger">{error}</p>}

        {preview && (
          <div className="flex flex-col gap-3" data-testid="product-import-preview">
            <p className="font-medium text-text">{t("summary", preview.totals)}</p>
            {preview.totals.duplicate > 0 && <p className="text-[13px]">{t("duplicates", { count: preview.totals.duplicate })}</p>}
            {preview.unknownColumns.length > 0 && <p className="text-[13px]">{t("unknownColumns", { columns: preview.unknownColumns.join(", ") })}</p>}
            {fileWarnings.length > 0 && (
              <ul className="banner banner-warn flex flex-col gap-1 text-[13px]">
                {fileWarnings.map((file) => (
                  <li key={file.name}>{file.error ? tx(`fileError.${file.error}`, { name: file.name }) : tx("otherRecipient", { name: file.name, issuer: file.issuerName ?? "" })}</li>
                ))}
              </ul>
            )}
            {preview.overLimit && <p role="alert" className="banner banner-danger">{t("overLimit", { limit: preview.limit, existing: preview.existing, created: preview.totals.created })}</p>}
            {xml && kept.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <p className="font-medium text-text">{tx("productsTitle")}</p>
                <ul className="max-h-[220px] overflow-y-auto rounded-md border border-border p-3 text-[13px]" aria-label={tx("productsTitle")}>
                  {kept.slice(0, SHOWN_ROWS).map((row) => (
                    <li key={row.line} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">{row.description}{row.status === "updated" ? ` · ${tx("updated")}` : ""}{row.cfop ? ` · CFOP ${row.cfop}` : ""}{row.stockAdd ? ` · ${tx("stockAdd", { quantity: formatQuantity(row.stockAdd, locale) })}` : ""}</span>
                      <span className="tabular-nums">{row.unitPrice !== null ? money(row.unitPrice) : ""}</span>
                    </li>
                  ))}
                  {kept.length > SHOWN_ROWS && <li>{t("moreProblems", { count: kept.length - SHOWN_ROWS })}</li>}
                </ul>
              </div>
            )}
            {problems.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <p className="font-medium text-text">{t("problemsTitle", { count: problems.length })}</p>
                <ul className="max-h-[220px] overflow-y-auto rounded-md border border-border p-3 text-[13px]">
                  {problems.slice(0, SHOWN_ROWS).map((row) => (
                    <li key={row.line}><span className="tabular-nums">{where(row)}</span>{row.description ? ` (${row.description})` : ""}: {problem(row)}</li>
                  ))}
                  {problems.length > SHOWN_ROWS && <li>{t("moreProblems", { count: problems.length - SHOWN_ROWS })}</li>}
                </ul>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={close} disabled={saving}>{tc("cancel")}</Button>
          <Button onClick={() => void save()} loading={saving} disabled={!preview || toSave === 0 || preview.overLimit || checking}>
            {t("confirm", { count: toSave })}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
