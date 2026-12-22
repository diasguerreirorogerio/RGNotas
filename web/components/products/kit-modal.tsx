"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { productStructure } from "@/lib/api";
import { MAX_KIT_ITEMS, isKit, kitItemsOf } from "@/lib/product-structure";
import type { KitComponent, ProductStructure } from "@/lib/product-structure";
import { parseQuantity, quantityInput } from "@/lib/stock";
import type { ProductFavorite } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

interface KitModalProps {
  companyId: string;
  product: ProductFavorite;
  products: ProductFavorite[];
  structure: ProductStructure;
  onClose: () => void;
  onSaved: (items: KitComponent[]) => void;
}

interface Line {
  productId: string;
  quantity: string;
}

const numeric = (text: string) => text.replace(/[^\d.,]/g, "");

/** What one kit is made of: selling the kit takes each of these products out of the stock. Mounted only while open. */
export function KitModal({ companyId, product, products, structure, onClose, onSaved }: KitModalProps) {
  const t = useTranslations("Products.kit");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [lines, setLines] = useState<Line[]>(() =>
    kitItemsOf(structure, product.id).map((item) => ({ productId: item.componentId, quantity: quantityInput(item.quantity, locale) })),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // A kit is made of plain products: never itself or another kit.
  const choices = products.filter((p) => p.id !== product.id && !isKit(structure, p.id));
  const quantities = lines.map((line) => parseQuantity(line.quantity));
  const badLine = lines.some((line, index) => !line.productId || quantities[index] === null || Number.isNaN(quantities[index]) || (quantities[index] as number) <= 0);

  function update(index: number, change: Partial<Line>) {
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...change } : line)));
  }

  async function save() {
    if (badLine) return;
    setSaving(true); setError(null);
    try {
      onSaved(await productStructure.setKit(companyId, product.id, lines.map((line, index) => ({ productId: line.productId, quantity: quantities[index] as number }))));
    } catch (cause) { setError(apiError(cause, t("saveFailed"))); }
    finally { setSaving(false); }
  }

  return (
    <Modal open onClose={onClose} title={t("title", { name: product.description })}>
      <div className="flex flex-col gap-4 text-[14px] text-text-2">
        <p className="text-[13px] text-text-3">{t("intro")}</p>
        {lines.length === 0 && <p className="text-text-3">{t("none")}</p>}
        {lines.map((line, index) => (
          <div key={index} className="flex flex-wrap items-end gap-3" data-testid="kit-line">
            <Field label={t("product")} className="min-w-[200px] flex-1">
              {(c) => (
                <Select {...c} value={line.productId} onChange={(event) => update(index, { productId: event.target.value })}>
                  <option value="">{t("choose")}</option>
                  {choices.map((p) => <option key={p.id} value={p.id}>{p.description}</option>)}
                </Select>
              )}
            </Field>
            <Field label={t("quantity")} className="w-[110px]">
              {(c) => <Input {...c} inputMode="decimal" value={line.quantity} onChange={(event) => update(index, { quantity: numeric(event.target.value) })} />}
            </Field>
            <Button variant="ghost" onClick={() => setLines((current) => current.filter((_, i) => i !== index))} aria-label={t("removeLine", { index: index + 1 })}>{tc("delete")}</Button>
          </div>
        ))}
        {lines.length < MAX_KIT_ITEMS && choices.length > 0 && (
          <div><Button variant="secondary" onClick={() => setLines((current) => [...current, { productId: "", quantity: "1" }])}>{t("add")}</Button></div>
        )}
        <p className="text-[13px] text-text-3">{t("stockNote")}</p>
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose} disabled={saving}>{tc("cancel")}</Button>
          <Button onClick={() => void save()} loading={saving} disabled={badLine}>{lines.length === 0 ? t("clear") : t("save")}</Button>
        </div>
      </div>
    </Modal>
  );
}
