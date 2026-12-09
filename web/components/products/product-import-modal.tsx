"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { productFavorites } from "@/lib/api";
import { saveBlob } from "@/lib/download";
import { productTemplateXlsx } from "@/lib/product-catalog";
import type { ProductImportResult, ProductImportRow } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

/** Rows with a problem listed in the preview; the totals still count all of them. */
const SHOWN_PROBLEMS = 50;

interface ProductImportModalProps {
  open: boolean;
  companyId: string;
  onClose: () => void;
  /** Called after the products were saved, to reload the list. */
  onSaved: (result: ProductImportResult) => void;
}

/** Product catalog from a spreadsheet: the file is checked first (nothing saved), then the person confirms. */
export function ProductImportModal({ open, companyId, onClose, onSaved }: ProductImportModalProps) {
  const t = useTranslations("Products.import");
  const tc = useTranslations("Common");
  const apiError = useApiErrorText();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ProductImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);

  function close() {
    setFile(null); setPreview(null); setError(null);
    onClose();
  }

  async function pick(next: File | null) {
    if (!next) return;
    setFile(next); setPreview(null); setError(null); setChecking(true);
    try { setPreview(await productFavorites.importSheet(companyId, next, true)); }
    catch (cause) { setError(apiError(cause, t("checkFailed"))); }
    finally { setChecking(false); }
  }

  async function save() {
    if (!file) return;
    setSaving(true); setError(null);
    try {
      const result = await productFavorites.importSheet(companyId, file, false);
      setFile(null); setPreview(null);
      onSaved(result);
    } catch (cause) { setError(apiError(cause, t("saveFailed"))); }
    finally { setSaving(false); }
  }

  const problem = (row: ProductImportRow) => row.errors.map((e) => t(`errors.${e.code}`, { field: t(`fields.${e.field}`) })).join("; ");
  const toSave = preview ? preview.totals.created + preview.totals.updated : 0;
  const problems = preview?.rows.filter((row) => row.status === "invalid") ?? [];

  return (
    <Modal open={open} onClose={close} title={t("title")} wide>
      <div className="flex flex-col gap-4 text-[14px] text-text-2">
        <p>{t("intro")}</p>
        <ul className="list-disc pl-5 text-[13px]">
          <li>{t("required")}</li>
          <li>{t("optional")}</li>
          <li>{t("rules")}</li>
        </ul>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" onClick={() => input.current?.click()} loading={checking} disabled={saving}>
            <FileSpreadsheet size={16} aria-hidden /> {file ? t("pickOther") : t("pick")}
          </Button>
          <Button variant="ghost" onClick={() => saveBlob(productTemplateXlsx(), "modelo-produtos.xlsx")}>{t("template")}</Button>
          <input ref={input} type="file" accept=".csv,.xlsx" className="sr-only" tabIndex={-1} aria-label={t("pick")} data-testid="product-sheet-input" onChange={(event) => { void pick(event.target.files?.[0] ?? null); event.target.value = ""; }} />
        </div>
        {file && <p className="text-[13px] text-text-3">{t("file", { name: file.name })}</p>}

        {error && <p role="alert" className="banner banner-danger">{error}</p>}

        {preview && (
          <div className="flex flex-col gap-3" data-testid="product-import-preview">
            <p className="font-medium text-text">{t("summary", preview.totals)}</p>
            {preview.totals.duplicate > 0 && <p className="text-[13px]">{t("duplicates", { count: preview.totals.duplicate })}</p>}
            {preview.unknownColumns.length > 0 && <p className="text-[13px]">{t("unknownColumns", { columns: preview.unknownColumns.join(", ") })}</p>}
            {preview.overLimit && <p role="alert" className="banner banner-danger">{t("overLimit", { limit: preview.limit, existing: preview.existing, created: preview.totals.created })}</p>}
            {problems.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <p className="font-medium text-text">{t("problemsTitle", { count: problems.length })}</p>
                <ul className="max-h-[220px] overflow-y-auto rounded-md border border-border p-3 text-[13px]">
                  {problems.slice(0, SHOWN_PROBLEMS).map((row) => (
                    <li key={row.line}><span className="tabular-nums">{t("line", { line: row.line })}</span>{row.description ? ` (${row.description})` : ""}: {problem(row)}</li>
                  ))}
                  {problems.length > SHOWN_PROBLEMS && <li>{t("moreProblems", { count: problems.length - SHOWN_PROBLEMS })}</li>}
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
