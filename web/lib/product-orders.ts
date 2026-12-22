import { emptyForm, emptyPayment, paymentsFor, toMoneyText, type NfeFormState, type NfeItemForm } from "./nfe-form";
import { emptyNfceForm, emptyNfcePayment, type NfceFormState } from "./nfce-form";

/** aberto, aceito, recusado, faturado. */
export type ProductOrderStatus = "open" | "accepted" | "declined" | "invoiced";

export interface ProductOrderCustomer {
  name: string;
  taxId: string | null;
  email: string | null;
  phone: string | null;
  street: string | null;
  number: string | null;
  district: string | null;
  zip: string | null;
  cityCode: string | null;
  city: string | null;
  state: string | null;
}

export interface ProductOrderItem {
  productId: string | null;
  code: string;
  gtin: string | null;
  description: string;
  ncm: string;
  cfop: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discount: number;
}

export interface ProductOrder {
  id: string;
  companyId: string;
  number: number;
  customer: ProductOrderCustomer;
  items: ProductOrderItem[];
  total: number;
  totalCents: number;
  notes: string | null;
  deliveryDate: string | null;
  status: ProductOrderStatus;
  nfeDocumentId: string | null;
  invoicedAt: string | null;
  /** Filled when the order came from the sales app (RG Vendas). */
  salespersonId?: string | null;
  salespersonName?: string | null;
  paymentTerms?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What the API takes to save an order: optional texts are left out when blank. */
export interface ProductOrderInput {
  companyId: string;
  customer: { name: string } & Partial<Record<Exclude<keyof ProductOrderCustomer, "name">, string>>;
  items: Array<{ productId?: string; code?: string; gtin?: string; description: string; ncm: string; cfop: string; unit: string; quantity: number; unitPrice: number; discount?: number }>;
  notes?: string;
  deliveryDate?: string;
}

export const ORDER_STATUSES: readonly ProductOrderStatus[] = ["open", "accepted", "declined", "invoiced"];

/** What the line is worth: quantity × price, less the discount, in reais (never below zero). */
export function lineTotal(item: Pick<ProductOrderItem, "quantity" | "unitPrice" | "discount">): number {
  return Math.max(0, Math.round(item.quantity * item.unitPrice * 100) - Math.round(item.discount * 100)) / 100;
}

export function orderTotal(items: ReadonlyArray<Pick<ProductOrderItem, "quantity" | "unitPrice" | "discount">>): number {
  return Math.round(items.reduce((sum, item) => sum + lineTotal(item) * 100, 0)) / 100;
}

/** The order's lines as the note's items: the quantity as typed, the price and the discount in BRL. */
export function orderItemsToForm(items: readonly ProductOrderItem[]): NfeItemForm[] {
  return items.map((item) => ({
    code: item.code, description: item.description, ncm: item.ncm, cfop: item.cfop, unit: item.unit,
    quantity: String(item.quantity).replace(".", ","), unitPrice: toMoneyText(item.unitPrice), csosn: "",
    ...(item.discount > 0 ? { discount: toMoneyText(item.discount) } : {}),
    cfopManual: true,
  }));
}

/** An NF-e filled with the order: the customer as the recipient, the lines as items, one payment of the total. */
export function orderToNfeForm(order: ProductOrder): NfeFormState {
  const base = emptyForm(order.companyId);
  const c = order.customer;
  const items = orderItemsToForm(order.items);
  return {
    ...base,
    natOp: "Venda de mercadoria",
    recipient: {
      ...base.recipient,
      taxId: c.taxId ?? "", name: c.name, email: c.email ?? "",
      street: c.street ?? "", number: c.number ?? "", district: c.district ?? "", zip: c.zip ?? "",
      cityCode: c.cityCode ?? "", city: c.city ?? "", state: c.state ?? "",
    },
    items,
    payments: paymentsFor(items, [emptyPayment()]),
    additionalInfo: order.notes ?? "",
  };
}

/** A NFC-e filled with the order: on a sale to the consumer only the name, document and e-mail go. */
export function orderToNfceForm(order: ProductOrder): NfceFormState {
  const base = emptyNfceForm(order.companyId);
  const items = orderItemsToForm(order.items);
  return {
    ...base,
    consumer: { taxId: order.customer.taxId ?? "", name: order.customer.name, email: order.customer.email ?? "" },
    items,
    payments: paymentsFor(items, [emptyNfcePayment()]),
    additionalInfo: order.notes ?? "",
  };
}
