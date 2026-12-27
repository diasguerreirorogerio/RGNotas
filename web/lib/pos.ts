import { cleanTaxId } from "./masks";
import type { NfceCardInput, NfceCreateInput, NfeCsosn, NfeItemInput } from "./nfe";
import type { ProductFavorite } from "./types";
import { sameGtin } from "./barcode";
import { spreadDiscount } from "./loyalty";

/** One product on the sale. The price is the one saved in the catalog, and it can be changed on the line. */
export interface CartLine { productId: string; code: string; gtin: string | null; description: string; ncm: string; cest: string | null; cfop: string; unit: string; unitPrice: number; quantity: number; csosn: NfeCsosn | null }

/** The ways to pay on the counter, in the order of the buttons (SEFAZ `tPag`). */
export const POS_MEANS = ["01", "17", "04", "03", "05"] as const;
export type PosMeans = (typeof POS_MEANS)[number];
export const CASH: PosMeans = "01";

/** Up to 3 decimals for the quantity (the NFC-e allows 4; the counter does not need more). */
const QUANTITY_MAX = 99_999;

const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const cents = (value: number) => Math.round(value * 100);

/**
 * What the search box means: "3*7891234567895" or "3x camiseta" asks for 3 units. A comma or a dot
 * gives a fraction ("0,5*arroz"). Without a valid prefix the quantity is 1.
 */
export function parseEntry(raw: string): { quantity: number; term: string } {
  const match = /^\s*(\d+(?:[.,]\d{1,3})?)\s*[*xX]\s*(.+)$/.exec(raw);
  if (!match) return { quantity: 1, term: raw.trim() };
  const quantity = Number(match[1].replace(",", "."));
  return quantity > 0 && quantity <= QUANTITY_MAX ? { quantity, term: match[2].trim() } : { quantity: 1, term: raw.trim() };
}

/** The product a scanner or a typed code points to: the same GTIN (leading zeros aside) or code, ignoring case. */
export function exactProduct(products: ProductFavorite[], term: string): ProductFavorite | undefined {
  const needle = term.trim();
  if (!needle) return undefined;
  const digits = needle.replace(/\D/g, "");
  return products.find((p) => (p.gtin !== null && digits.length >= 8 && sameGtin(p.gtin, digits)) || (p.code !== "" && fold(p.code) === fold(needle)));
}

/** Search by name, code or GTIN, ignoring case and accents; at most `limit` results. */
export function searchProducts(products: ProductFavorite[], term: string, limit = 8): ProductFavorite[] {
  const needle = fold(term.trim());
  if (!needle) return [];
  const digits = needle.replace(/\D/g, "");
  return products.filter((p) => fold(p.description).includes(needle) || fold(p.code).includes(needle) || (digits.length >= 4 && (p.gtin ?? "").includes(digits))).slice(0, limit);
}

/** Adds a product; the same product again adds to its line instead of repeating it. */
export function addToCart(cart: CartLine[], product: ProductFavorite, quantity = 1): CartLine[] {
  const found = cart.find((line) => line.productId === product.id);
  if (found) return cart.map((line) => (line === found ? { ...line, quantity: Math.min(QUANTITY_MAX, roundQuantity(line.quantity + quantity)) } : line));
  return [...cart, {
    productId: product.id, code: product.code, gtin: product.gtin, description: product.description, ncm: product.ncm, cest: product.cest,
    cfop: product.cfop ?? "5102", unit: product.unit || "UN", unitPrice: product.unitPrice, quantity, csosn: product.csosn,
  }];
}

const roundQuantity = (value: number) => Math.round(value * 1000) / 1000;

export function setQuantity(cart: CartLine[], productId: string, quantity: number): CartLine[] {
  if (!(quantity > 0)) return cart.filter((line) => line.productId !== productId);
  return cart.map((line) => (line.productId === productId ? { ...line, quantity: Math.min(QUANTITY_MAX, roundQuantity(quantity)) } : line));
}

/** The line total as the NFC-e computes it: quantity times price, rounded to cents. */
export const lineAmount = (line: Pick<CartLine, "quantity" | "unitPrice">) => cents(line.quantity * line.unitPrice) / 100;
export const cartTotal = (cart: CartLine[]) => cart.reduce((sum, line) => sum + cents(lineAmount(line)), 0) / 100;

/** The change for cash: what was received minus the total, never below zero. */
export function changeFor(total: number, received: number): number {
  return Math.max(0, cents(received) - cents(total)) / 100;
}

export interface PosSale { companyId: string; cart: CartLine[]; means: PosMeans; received: number; taxId: string; email: string; /** Goes on the note only with the CPF/CNPJ. */ name?: string; /** Card or Pix data of the payment; ignored for cash. */ card?: NfceCardInput; /** Cashback used, spread over the items as their discount. */ discountCents?: number }

/** The NFC-e of the sale: one payment for the total; cash also says what was received and the change. */
export function toSaleInput(sale: PosSale): NfceCreateInput {
  const discounts = spreadDiscount(sale.cart, sale.discountCents ?? 0);
  const discount = discounts.reduce((sum, value) => sum + value, 0);
  const total = (Math.round(cartTotal(sale.cart) * 100) - discount) / 100;
  const items: NfeItemInput[] = sale.cart.map((line, index) => ({
    code: line.code.trim() || `ITEM-${index + 1}`, ...(line.gtin ? { gtin: line.gtin } : {}), description: line.description, ncm: line.ncm,
    ...(line.cest ? { cest: line.cest } : {}), cfop: line.cfop, unit: line.unit, quantity: line.quantity, unitPrice: line.unitPrice,
    ...(line.csosn ? { tax: { csosn: line.csosn } } : {}),
    ...(discounts[index] > 0 ? { discount: discounts[index] / 100 } : {}),
  }));
  const cash = sale.means === CASH && sale.received > total;
  const taxId = cleanTaxId(sale.taxId);
  const email = sale.email.trim();
  const name = sale.name?.trim().slice(0, 60) ?? "";
  const recipient = { ...(taxId ? { taxId } : {}), ...(taxId && name ? { name } : {}), ...(email ? { email } : {}) };
  return {
    companyId: sale.companyId,
    ...(Object.keys(recipient).length > 0 ? { recipient } : {}),
    items,
    // The SEFAZ reads the cash payment as what was handed over, and the change as what went back.
    payments: [{ tPag: sale.means, amount: cash ? sale.received : total, ...(sale.means !== CASH && sale.card ? { card: sale.card } : {}) }],
    ...(cash ? { change: changeFor(total, sale.received) } : {}),
    sendEmail: email !== "",
  };
}
