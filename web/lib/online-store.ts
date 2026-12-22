import { emptyForm, emptyPayment, paymentsFor, toMoneyText, type NfeFormState, type NfeItemForm } from "./nfe-form";

export type OnlineOrderStatus = "pending" | "invoiced" | "ignored";

export interface OnlineStoreConnection {
  id: string;
  companyId: string;
  platform: "nuvemshop";
  storeId: string;
  lastEventAt: string | null;
  createdAt: string;
  /** Null when the server has no public address set. */
  webhookUrl: string | null;
}

export interface OnlineOrderCustomer {
  name: string;
  taxId: string | null;
  email: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  zip: string | null;
  city: string | null;
  state: string | null;
}

export interface OnlineOrderItem {
  productId: string | null;
  sku: string | null;
  description: string;
  ncm: string;
  cfop: string;
  unit: string;
  quantity: number;
  unitPrice: number;
}

export interface OnlineOrder {
  id: string;
  companyId: string;
  connectionId: string;
  externalId: string;
  externalNumber: string | null;
  status: OnlineOrderStatus;
  customer: OnlineOrderCustomer;
  items: OnlineOrderItem[];
  shippingCents: number;
  discountCents: number;
  totalCents: number;
  nfeDocumentId: string | null;
  paidAt: string | null;
  createdAt: string;
}

/** Lines that matched no saved product: the note needs their NCM before it goes. */
export const unmatchedItems = (order: Pick<OnlineOrder, "items">) => order.items.filter((item) => !item.productId || !item.ncm);

/**
 * The shipping and the discount spread over the lines by their value, in cents, so that the note's
 * total is the order's: the last line takes what rounding leaves.
 */
export function spread(totalCents: number, lineCents: number[]): number[] {
  const sum = lineCents.reduce((a, b) => a + b, 0);
  if (totalCents <= 0 || sum <= 0) return lineCents.map(() => 0);
  const shares = lineCents.map((value) => Math.floor((totalCents * value) / sum));
  shares[shares.length - 1] += totalCents - shares.reduce((a, b) => a + b, 0);
  return shares;
}

/** An NF-e filled with the store's order: the buyer as the recipient (city code left to the person), the lines with the shipping and the discount, one payment of the total. */
export function onlineOrderToNfeForm(order: OnlineOrder): NfeFormState {
  const base = emptyForm(order.companyId);
  const c = order.customer;
  const lineCents = order.items.map((item) => Math.round(item.quantity * item.unitPrice * 100));
  const freight = spread(order.shippingCents, lineCents);
  const discount = spread(order.discountCents, lineCents);
  const money = (cents: number) => (cents > 0 ? toMoneyText(cents / 100) : undefined);
  const items: NfeItemForm[] = order.items.map((item, index) => ({
    code: item.sku ?? "", description: item.description, ncm: item.ncm, cfop: item.cfop, unit: item.unit,
    quantity: String(item.quantity).replace(".", ","), unitPrice: toMoneyText(item.unitPrice), csosn: "",
    ...(money(freight[index]) ? { freight: money(freight[index]) } : {}),
    ...(money(discount[index]) ? { discount: money(discount[index]) } : {}),
  }));
  return {
    ...base,
    natOp: "Venda de mercadoria",
    recipient: {
      ...base.recipient,
      taxId: c.taxId ?? "", name: c.name, email: c.email ?? "",
      street: c.street ?? "", number: c.number ?? "", complement: c.complement ?? "", district: c.district ?? "",
      zip: c.zip ?? "", city: c.city ?? "", state: c.state ?? "",
    },
    items,
    payments: paymentsFor(items, [emptyPayment()]),
    additionalInfo: order.externalNumber ? `Pedido ${order.externalNumber} da loja virtual` : "",
  };
}
