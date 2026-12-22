"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { priceRules } from "@/lib/api";
import type { PriceRule } from "@/lib/price-rules";
import { parseQuantity, quantityInput } from "@/lib/stock";
import type { ProductFavorite } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

interface PriceRulesModalProps {
  companyId: string;
  product: ProductFavorite;
  rule: PriceRule | undefined;
  onClose: () => void;
  /** Null when the rule was removed. */
  onSaved: (productId: string, rule: PriceRule | null) => void;
}

const numeric = (text: string) => text.replace(/[^\d.,]/g, "");
const fromText = (value: string | null, locale: string) => (value === null ? "" : quantityInput(Number(value), locale));

/** Preço de atacado (from a quantity on) and a promotion with start and end, of one product. Mounted only while open. */
export function PriceRulesModal({ companyId, product, rule, onClose, onSaved }: PriceRulesModalProps) {
  const t = useTranslations("Products.priceRules");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [wholesalePrice, setWholesalePrice] = useState(fromText(rule?.wholesalePrice ?? null, locale));
  const [wholesaleMin, setWholesaleMin] = useState(fromText(rule?.wholesaleMinQuantity ?? null, locale));
  const [promoPrice, setPromoPrice] = useState(fromText(rule?.promoPrice ?? null, locale));
  const [promoStart, setPromoStart] = useState(rule?.promoStartsOn ?? "");
  const [promoEnd, setPromoEnd] = useState(rule?.promoEndsOn ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const wPrice = parseQuantity(wholesalePrice);
  const wMin = parseQuantity(wholesaleMin);
  const pPrice = parseQuantity(promoPrice);
  const bad = (value: number | null) => value !== null && Number.isNaN(value);
  const wholesaleHalf = (wPrice === null) !== (wMin === null);
  const promoParts = [pPrice, promoStart || null, promoEnd || null];
  const promoHalf = promoParts.some((v) => v === null) && promoParts.some((v) => v !== null);
  const promoDates = Boolean(promoStart && promoEnd && promoEnd < promoStart);
  const minZero = wMin !== null && !Number.isNaN(wMin) && wMin <= 0;
  const invalid = bad(wPrice) || bad(wMin) || bad(pPrice) || wholesaleHalf || promoHalf || promoDates || minZero;

  async function send(body: Parameters<typeof priceRules.save>[2]) {
    setSaving(true); setError(null);
    try { onSaved(product.id, await priceRules.save(companyId, product.id, body)); }
    catch (cause) { setError(apiError(cause, t("saveFailed"))); }
    finally { setSaving(false); }
  }

  const save = () => {
    if (invalid) return;
    void send({ wholesalePrice: wPrice, wholesaleMinQuantity: wMin, promoPrice: pPrice, promoStartsOn: promoStart || null, promoEndsOn: promoEnd || null });
  };
  const remove = () => void send({ wholesalePrice: null, wholesaleMinQuantity: null, promoPrice: null, promoStartsOn: null, promoEndsOn: null });

  return (
    <Modal open onClose={onClose} title={t("title", { name: product.description })}>
      <div className="flex flex-col gap-4 text-[14px] text-text-2">
        <p className="text-[13px] text-text-3">{t("intro", { price: quantityInput(product.unitPrice, locale) })}</p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium text-text">{t("wholesale")}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("wholesalePrice")} error={bad(wPrice) ? t("invalid") : undefined}>
              {(c) => <Input {...c} inputMode="decimal" value={wholesalePrice} onChange={(event) => setWholesalePrice(numeric(event.target.value))} />}
            </Field>
            <Field label={t("wholesaleMin")} hint={t("wholesaleMinHint")} error={bad(wMin) || minZero ? t("invalid") : undefined}>
              {(c) => <Input {...c} inputMode="decimal" value={wholesaleMin} onChange={(event) => setWholesaleMin(numeric(event.target.value))} />}
            </Field>
          </div>
          {wholesaleHalf && <p className="text-[13px] text-danger">{t("wholesaleHalf")}</p>}
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium text-text">{t("promo")}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("promoPrice")} error={bad(pPrice) ? t("invalid") : undefined}>
              {(c) => <Input {...c} inputMode="decimal" value={promoPrice} onChange={(event) => setPromoPrice(numeric(event.target.value))} />}
            </Field>
            <Field label={t("promoStart")}>
              {(c) => <Input {...c} type="date" value={promoStart} max={promoEnd || undefined} onChange={(event) => setPromoStart(event.target.value)} />}
            </Field>
            <Field label={t("promoEnd")}>
              {(c) => <Input {...c} type="date" value={promoEnd} min={promoStart || undefined} onChange={(event) => setPromoEnd(event.target.value)} />}
            </Field>
          </div>
          {promoHalf && <p className="text-[13px] text-danger">{t("promoHalf")}</p>}
          {promoDates && <p className="text-[13px] text-danger">{t("promoDates")}</p>}
        </fieldset>
        <p className="text-[12.5px] text-text-4">{t("where")}</p>
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        <div className="flex flex-wrap justify-end gap-3">
          {rule && <Button variant="ghost" onClick={remove} disabled={saving}>{t("remove")}</Button>}
          <Button variant="ghost" onClick={onClose} disabled={saving}>{tc("cancel")}</Button>
          <Button onClick={save} loading={saving} disabled={invalid}>{t("save")}</Button>
        </div>
      </div>
    </Modal>
  );
}
