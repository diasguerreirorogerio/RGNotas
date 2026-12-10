"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { productFavorites } from "@/lib/api";
import { formatQuantity, parseQuantity, quantityInput } from "@/lib/stock";
import type { ProductFavorite, StockMovement } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

interface StockModalProps {
  companyId: string;
  product: ProductFavorite;
  /** False hides the form: the person only reads the movements. */
  canEdit: boolean;
  onClose: () => void;
  onSaved: (product: ProductFavorite) => void;
}

/** The counted stock and the minimum of one product, and its latest movements. Mounted only while open. */
export function StockModal({ companyId, product, canEdit, onClose, onSaved }: StockModalProps) {
  const t = useTranslations("Products.stock");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [track, setTrack] = useState(product.stockQuantity != null);
  const [quantity, setQuantity] = useState(quantityInput(product.stockQuantity ?? (track ? 0 : null), locale));
  const [min, setMin] = useState(quantityInput(product.stockMin, locale));
  const [note, setNote] = useState("");
  const [movements, setMovements] = useState<StockMovement[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    productFavorites.stockMovements(companyId, product.id, controller.signal)
      .then((list) => { if (!controller.signal.aborted) setMovements(list); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setMovements([]); setHistoryError(apiError(cause, t("historyFailed"))); } });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, product.id]);

  const quantityValue = parseQuantity(quantity);
  const minValue = parseQuantity(min);
  const quantityBad = track && (quantityValue === null || Number.isNaN(quantityValue));
  const minBad = track && minValue !== null && Number.isNaN(minValue);
  const date = (iso: string) => new Intl.DateTimeFormat(locale === "pt" ? "pt-BR" : "en-US", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

  async function save() {
    if (quantityBad || minBad) return;
    setSaving(true); setError(null);
    try {
      const saved = await productFavorites.adjustStock(companyId, product.id, track
        ? { quantity: quantityValue, min: minValue, ...(note.trim() ? { note: note.trim() } : {}) }
        : { quantity: null });
      onSaved(saved);
    } catch (cause) { setError(apiError(cause, t("saveFailed"))); }
    finally { setSaving(false); }
  }

  return (
    <Modal open onClose={onClose} title={t("title", { name: product.description })}>
      <div className="flex flex-col gap-4 text-[14px] text-text-2">
        {canEdit && (
          <>
            <label className="flex items-center gap-2 text-text">
              <input type="checkbox" checked={track} onChange={(event) => { setTrack(event.target.checked); if (event.target.checked && quantity === "") setQuantity("0"); }} />
              {t("track")}
            </label>
            <p className="text-[13px] text-text-3">{t("trackHint")}</p>
            {track && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("quantity")} error={quantityBad ? t("invalid") : undefined}>
                  {(c) => <Input {...c} inputMode="decimal" value={quantity} onChange={(event) => setQuantity(event.target.value.replace(/[^\d.,]/g, ""))} />}
                </Field>
                <Field label={t("min")} hint={t("minHint")} error={minBad ? t("invalid") : undefined} optionalLabel={t("optional")}>
                  {(c) => <Input {...c} inputMode="decimal" value={min} onChange={(event) => setMin(event.target.value.replace(/[^\d.,]/g, ""))} />}
                </Field>
                <Field label={t("note")} className="sm:col-span-2" optionalLabel={t("optional")}>
                  {(c) => <Input {...c} maxLength={200} placeholder={t("notePlaceholder")} value={note} onChange={(event) => setNote(event.target.value)} />}
                </Field>
              </div>
            )}
            {error && <p role="alert" className="banner banner-danger">{error}</p>}
            <div className="flex justify-end gap-3">
              <Button variant="ghost" onClick={onClose} disabled={saving}>{tc("cancel")}</Button>
              <Button onClick={() => void save()} loading={saving} disabled={quantityBad || minBad}>{t("save")}</Button>
            </div>
          </>
        )}

        <div className="flex flex-col gap-1.5">
          <p className="font-medium text-text">{t("history")}</p>
          {historyError && <p role="alert" className="banner banner-danger">{historyError}</p>}
          {movements === null ? <p className="text-[13px] text-text-3">{tc("loading")}</p> : movements.length === 0 ? (
            !historyError && <p className="text-[13px] text-text-3">{t("historyEmpty")}</p>
          ) : (
            <ul className="max-h-[260px] overflow-y-auto rounded-md border border-border p-3 text-[13px]" aria-label={t("history")}>
              {movements.map((movement) => (
                <li key={movement.id} className="flex justify-between gap-3 py-0.5">
                  <span className="min-w-0">
                    <span className="text-text">{t(`kind.${movement.kind}`)}</span>
                    {movement.note ? <span className="text-text-3"> · {movement.note}</span> : null}
                    <span className="block text-[12px] text-text-3">{date(movement.createdAt)}</span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className={movement.quantity < 0 ? "text-danger" : "text-text"}>{movement.quantity > 0 ? "+" : ""}{formatQuantity(movement.quantity, locale)}</span>
                    <span className="block text-[12px] text-text-3">{t("balance", { balance: formatQuantity(movement.balanceAfter, locale) })}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {!canEdit && <div className="flex justify-end"><Button variant="ghost" onClick={onClose}>{tc("close")}</Button></div>}
      </div>
    </Modal>
  );
}
