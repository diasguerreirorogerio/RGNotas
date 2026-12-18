"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { productFavorites } from "@/lib/api";
import { marginPercent, priceForMargin } from "@/lib/pricing";
import { parseQuantity, quantityInput } from "@/lib/stock";
import type { ProductFavorite } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

interface PricingModalProps {
  companyId: string;
  product: ProductFavorite;
  onClose: () => void;
  onSaved: (product: ProductFavorite) => void;
}

const numeric = (text: string) => text.replace(/[^\d.,]/g, "");

/** The unit cost and the selling price of one product, with the margin they leave. Mounted only while open. */
export function PricingModal({ companyId, product, onClose, onSaved }: PricingModalProps) {
  const t = useTranslations("Products.pricing");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [cost, setCost] = useState(quantityInput(product.costPrice, locale));
  const [price, setPrice] = useState(quantityInput(product.unitPrice, locale));
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const costValue = parseQuantity(cost);
  const priceValue = parseQuantity(price);
  const targetValue = parseQuantity(target);
  const costBad = costValue !== null && Number.isNaN(costValue);
  const priceBad = priceValue === null || Number.isNaN(priceValue);
  const margin = !costBad && !priceBad ? marginPercent({ costPrice: costValue, unitPrice: priceValue as number }) : null;
  const suggested = costValue !== null && !costBad && targetValue !== null && !Number.isNaN(targetValue) ? priceForMargin(costValue, targetValue) : null;
  const percent = (value: number) => new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { maximumFractionDigits: 1 }).format(value);

  async function save() {
    if (costBad || priceBad) return;
    setSaving(true); setError(null);
    try { onSaved(await productFavorites.setPricing(companyId, product.id, { costPrice: costValue, unitPrice: priceValue as number })); }
    catch (cause) { setError(apiError(cause, t("saveFailed"))); }
    finally { setSaving(false); }
  }

  return (
    <Modal open onClose={onClose} title={t("title", { name: product.description })}>
      <div className="flex flex-col gap-4 text-[14px] text-text-2">
        <p className="text-[13px] text-text-3">{t("intro")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("cost")} hint={t("costHint")} error={costBad ? t("invalid") : undefined}>
            {(c) => <Input {...c} inputMode="decimal" value={cost} onChange={(event) => setCost(numeric(event.target.value))} />}
          </Field>
          <Field label={t("price")} error={price.trim() === "" ? t("priceRequired") : priceBad ? t("invalid") : undefined}>
            {(c) => <Input {...c} inputMode="decimal" value={price} onChange={(event) => setPrice(numeric(event.target.value))} />}
          </Field>
        </div>
        <p data-testid="pricing-margin">
          <span className="text-text">{t("margin")}: </span>
          {margin === null ? t("unknown") : <span className={margin < 0 ? "text-danger" : undefined}>{t("marginValue", { margin: percent(margin) })}{margin < 0 ? ` · ${t("belowCost")}` : ""}</span>}
        </p>
        {costValue !== null && !costBad && (
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t("targetMargin")}>
              {(c) => <Input {...c} inputMode="decimal" className="max-w-[120px]" value={target} onChange={(event) => setTarget(numeric(event.target.value))} />}
            </Field>
            {suggested !== null && <Button variant="secondary" onClick={() => setPrice(quantityInput(suggested, locale))}>{t("apply")}: {quantityInput(suggested, locale)}</Button>}
          </div>
        )}
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose} disabled={saving}>{tc("cancel")}</Button>
          <Button onClick={() => void save()} loading={saving} disabled={costBad || priceBad}>{t("save")}</Button>
        </div>
      </div>
    </Modal>
  );
}
