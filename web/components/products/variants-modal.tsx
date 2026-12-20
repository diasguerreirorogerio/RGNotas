"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { productStructure } from "@/lib/api";
import { MAX_VARIANTS, parseOptions, previewLabels } from "@/lib/product-structure";
import type { ProductFavorite } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

interface VariantsModalProps {
  companyId: string;
  product: ProductFavorite;
  onClose: () => void;
  onSaved: (count: number) => void;
}

const PREVIEW_MAX = 12;

/** Sizes and colours of one product: each combination becomes a product of its own. Mounted only while open. */
export function VariantsModal({ companyId, product, onClose, onSaved }: VariantsModalProps) {
  const t = useTranslations("Products.variants");
  const tc = useTranslations("Common");
  const apiError = useApiErrorText();
  const [sizes, setSizes] = useState("");
  const [colors, setColors] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const sizeList = parseOptions(sizes);
  const colorList = parseOptions(colors);
  const labels = previewLabels(sizeList, colorList);
  const tooMany = labels.length > MAX_VARIANTS;

  async function save() {
    if (labels.length === 0 || tooMany) return;
    setSaving(true); setError(null);
    try {
      const saved = await productStructure.createVariants(companyId, product.id, { sizes: sizeList, colors: colorList });
      onSaved(saved.length);
    } catch (cause) { setError(apiError(cause, t("saveFailed"))); }
    finally { setSaving(false); }
  }

  return (
    <Modal open onClose={onClose} title={t("title", { name: product.description })}>
      <div className="flex flex-col gap-4 text-[14px] text-text-2">
        <p className="text-[13px] text-text-3">{t("intro")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("sizes")} hint={t("sizesHint")}>
            {(c) => <Input {...c} value={sizes} onChange={(event) => setSizes(event.target.value)} />}
          </Field>
          <Field label={t("colors")} hint={t("colorsHint")}>
            {(c) => <Input {...c} value={colors} onChange={(event) => setColors(event.target.value)} />}
          </Field>
        </div>
        {labels.length > 0 && (
          <div data-testid="variants-preview">
            <p className="text-text">{t("preview", { count: labels.length })}</p>
            <p className="text-[13px] text-text-3">
              {labels.slice(0, PREVIEW_MAX).map((label) => `${product.description} ${label}`).join(" · ")}
              {labels.length > PREVIEW_MAX ? ` · ${t("more", { count: labels.length - PREVIEW_MAX })}` : ""}
            </p>
          </div>
        )}
        {tooMany && <p role="alert" className="banner banner-danger">{t("tooMany", { max: MAX_VARIANTS })}</p>}
        <p className="text-[13px] text-text-3">{t("copyNote")}</p>
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose} disabled={saving}>{tc("cancel")}</Button>
          <Button onClick={() => void save()} loading={saving} disabled={labels.length === 0 || tooMany}>{t("save", { count: labels.length })}</Button>
        </div>
      </div>
    </Modal>
  );
}
