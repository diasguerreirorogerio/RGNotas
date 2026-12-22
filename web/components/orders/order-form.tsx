"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { productFavorites, productOrders } from "@/lib/api";
import { formatBrl } from "@/lib/platform-admin";
import { orderTotal, type ProductOrder, type ProductOrderInput } from "@/lib/product-orders";
import { parseQuantity, quantityInput } from "@/lib/stock";
import type { Company, ProductFavorite } from "@/lib/types";
import { useApiErrorText } from "@/lib/use-api-error";

interface OrderFormProps {
  open: boolean;
  /** Null for a new order. */
  order: ProductOrder | null;
  companies: Company[];
  onClose: () => void;
  onSaved: () => void;
}

interface Line {
  productId: string;
  quantity: string;
  unitPrice: string;
  discount: string;
}

const numeric = (text: string) => text.replace(/[^\d.,]/g, "");
const CUSTOMER_FIELDS = ["taxId", "email", "phone", "street", "number", "district", "zip", "cityCode", "city", "state"] as const;
type CustomerField = (typeof CUSTOMER_FIELDS)[number];

/** A product order: the customer and the saved products with their quantities. */
export function OrderForm({ open, order, companies, onClose, onSaved }: OrderFormProps) {
  const t = useTranslations("Orders.form");
  const tc = useTranslations("Common");
  const locale = useLocale();
  const apiError = useApiErrorText();
  const [companyId, setCompanyId] = useState(order?.companyId ?? companies[0]?.id ?? "");
  const [name, setName] = useState(order?.customer.name ?? "");
  const [customer, setCustomer] = useState<Record<CustomerField, string>>(() =>
    Object.fromEntries(CUSTOMER_FIELDS.map((key) => [key, order?.customer[key] ?? ""])) as Record<CustomerField, string>,
  );
  const [products, setProducts] = useState<ProductFavorite[] | null>(null);
  const [lines, setLines] = useState<Line[]>(() => (order?.items ?? []).map((item) => ({
    productId: item.productId ?? "", quantity: quantityInput(item.quantity, locale), unitPrice: quantityInput(item.unitPrice, locale), discount: item.discount > 0 ? quantityInput(item.discount, locale) : "",
  })));
  const [notes, setNotes] = useState(order?.notes ?? "");
  const [deliveryDate, setDeliveryDate] = useState(order?.deliveryDate ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!companyId) return;
    const controller = new AbortController();
    productFavorites.list(companyId, controller.signal)
      .then((list) => { if (!controller.signal.aborted) setProducts(list); })
      .catch(() => { if (!controller.signal.aborted) setProducts([]); });
    return () => controller.abort();
  }, [companyId]);

  const byId = new Map((products ?? []).map((p) => [p.id, p]));
  // A line of an order saved before its product was removed keeps what the order recorded.
  const recorded = new Map((order?.items ?? []).filter((item) => item.productId).map((item) => [item.productId as string, item]));
  const parsed = lines.map((line) => ({ quantity: parseQuantity(line.quantity), unitPrice: parseQuantity(line.unitPrice), discount: line.discount.trim() ? parseQuantity(line.discount) : 0 }));
  const lineBad = (index: number) => {
    const value = parsed[index];
    const line = lines[index];
    return !line.productId || (!byId.has(line.productId) && !recorded.has(line.productId))
      || value.quantity === null || Number.isNaN(value.quantity) || value.quantity <= 0
      || value.unitPrice === null || Number.isNaN(value.unitPrice) || value.unitPrice < 0
      || value.discount === null || Number.isNaN(value.discount) || value.discount < 0;
  };
  const anyBad = lines.length === 0 || lines.some((_, index) => lineBad(index)) || name.trim() === "" || !companyId;
  const total = anyBad ? null : orderTotal(parsed.map((value) => ({ quantity: value.quantity as number, unitPrice: value.unitPrice as number, discount: value.discount as number })));

  function update(index: number, change: Partial<Line>) {
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...change } : line)));
  }

  function pick(index: number, productId: string) {
    const product = byId.get(productId);
    update(index, { productId, ...(product ? { unitPrice: quantityInput(product.unitPrice, locale) } : {}) });
  }

  async function save() {
    if (anyBad) return;
    const input: ProductOrderInput = {
      companyId,
      customer: { name: name.trim(), ...Object.fromEntries(CUSTOMER_FIELDS.filter((key) => customer[key].trim()).map((key) => [key, customer[key].trim()])) },
      items: lines.map((line, index) => {
        const product = byId.get(line.productId);
        const old = recorded.get(line.productId);
        const source = product
          ? { code: product.code ?? "", gtin: product.gtin ?? undefined, description: product.description, ncm: product.ncm, cfop: product.cfop ?? "5102", unit: product.unit }
          : { code: old?.code ?? "", gtin: old?.gtin ?? undefined, description: old?.description ?? "", ncm: old?.ncm ?? "", cfop: old?.cfop ?? "5102", unit: old?.unit ?? "UN" };
        const value = parsed[index];
        return {
          productId: line.productId, ...source, ...(source.code ? {} : { code: undefined }),
          quantity: value.quantity as number, unitPrice: value.unitPrice as number,
          ...(value.discount ? { discount: value.discount } : {}),
        };
      }),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(deliveryDate ? { deliveryDate } : {}),
    };
    setSaving(true); setError(null);
    try {
      if (order) await productOrders.update(order.id, input);
      else await productOrders.create(input);
      onSaved();
    } catch (cause) { setError(apiError(cause, t("saveFailed"))); }
    finally { setSaving(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title={order ? t("editTitle", { number: order.number }) : t("newTitle")}>
      <div className="flex flex-col gap-4 text-[14px] text-text-2">
        {companies.length > 1 && (
          <Field label={t("company")}>
            {(c) => (
              <Select {...c} value={companyId} disabled={order !== null} onChange={(event) => { setCompanyId(event.target.value); setLines([]); setProducts(null); }}>
                {companies.map((company) => <option key={company.id} value={company.id}>{company.tradeName || company.legalName}</option>)}
              </Select>
            )}
          </Field>
        )}
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 font-medium text-text">{t("customer")}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("name")}>{(c) => <Input {...c} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />}</Field>
            <Field label={t("taxId")}>{(c) => <Input {...c} inputMode="numeric" value={customer.taxId} onChange={(event) => setCustomer({ ...customer, taxId: event.target.value })} />}</Field>
            <Field label={t("email")}>{(c) => <Input {...c} type="email" value={customer.email} onChange={(event) => setCustomer({ ...customer, email: event.target.value })} />}</Field>
            <Field label={t("phone")}>{(c) => <Input {...c} type="tel" value={customer.phone} onChange={(event) => setCustomer({ ...customer, phone: event.target.value })} />}</Field>
          </div>
          <details>
            <summary className="cursor-pointer text-[13px] text-text-3">{t("address")}</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {(["street", "number", "district", "zip", "cityCode", "city", "state"] as const).map((key) => (
                <Field key={key} label={t(`addressFields.${key}`)}>{(c) => <Input {...c} value={customer[key]} onChange={(event) => setCustomer({ ...customer, [key]: event.target.value })} />}</Field>
              ))}
            </div>
            <p className="mt-2 text-[12.5px] text-text-4">{t("addressHint")}</p>
          </details>
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 font-medium text-text">{t("items")}</legend>
          {lines.length === 0 && <p className="text-text-3">{products !== null && products.length === 0 ? t("noProducts") : t("noItems")}</p>}
          {lines.map((line, index) => {
            const product = byId.get(line.productId);
            const short = product && product.stockQuantity != null && parsed[index].quantity !== null && (parsed[index].quantity as number) > product.stockQuantity;
            return (
              <div key={index} className="flex flex-wrap items-end gap-2" data-testid="order-line">
                <Field label={t("product")} className="min-w-[200px] flex-1">
                  {(c) => (
                    <Select {...c} value={line.productId} onChange={(event) => pick(index, event.target.value)}>
                      <option value="">{t("choose")}</option>
                      {(products ?? []).map((p) => <option key={p.id} value={p.id}>{p.code ? `${p.code} · ` : ""}{p.description}</option>)}
                      {line.productId && !byId.has(line.productId) && recorded.has(line.productId) && <option value={line.productId}>{recorded.get(line.productId)?.description}</option>}
                    </Select>
                  )}
                </Field>
                <Field label={t("quantity")} className="w-[90px]">{(c) => <Input {...c} inputMode="decimal" value={line.quantity} onChange={(event) => update(index, { quantity: numeric(event.target.value) })} />}</Field>
                <Field label={t("unitPrice")} className="w-[110px]">{(c) => <Input {...c} inputMode="decimal" value={line.unitPrice} onChange={(event) => update(index, { unitPrice: numeric(event.target.value) })} />}</Field>
                <Field label={t("discount")} className="w-[100px]">{(c) => <Input {...c} inputMode="decimal" value={line.discount} onChange={(event) => update(index, { discount: numeric(event.target.value) })} />}</Field>
                <Button variant="ghost" onClick={() => setLines((current) => current.filter((_, i) => i !== index))} aria-label={t("removeLine", { index: index + 1 })}><Trash2 size={15} aria-hidden /></Button>
                {short && product && <p className="w-full text-[12.5px] text-warn">{t("short", { stock: quantityInput(product.stockQuantity, locale), unit: product.unit })}</p>}
              </div>
            );
          })}
          {products !== null && products.length > 0 && (
            <div><Button variant="secondary" onClick={() => setLines((current) => [...current, { productId: "", quantity: "1", unitPrice: "", discount: "" }])}><Plus size={15} aria-hidden /> {t("add")}</Button></div>
          )}
          <p className="text-text" data-testid="order-total">{t("total")}: {total === null ? "—" : formatBrl(Math.round(total * 100), locale)}</p>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("deliveryDate")}>{(c) => <Input {...c} type="date" value={deliveryDate} onChange={(event) => setDeliveryDate(event.target.value)} />}</Field>
          <Field label={t("notes")} hint={t("notesHint")}>{(c) => <Input {...c} value={notes} maxLength={2000} onChange={(event) => setNotes(event.target.value)} />}</Field>
        </div>
        {error && <p role="alert" className="banner banner-danger">{error}</p>}
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose} disabled={saving}>{tc("cancel")}</Button>
          <Button onClick={() => void save()} loading={saving} disabled={anyBad}>{t("save")}</Button>
        </div>
      </div>
    </Modal>
  );
}
