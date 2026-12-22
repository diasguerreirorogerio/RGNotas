import { centsToString, toCents } from './totals';

/**
 * The `cobr` group of the NF-e: the invoice (`fat`) and its installments (`dup`), for a sale paid in
 * 30/60/90 days. The installments are numbered 001, 002... in the order of their due dates.
 */
export interface NfeInstallment {
  /** `nDup`: 001, 002... */
  number: string;
  /** `dVenc`, YYYY-MM-DD. */
  dueDate: string;
  cents: number;
}

export interface NfeBilling {
  /** `nFat`; left out, the NF-e number is not repeated here. */
  invoiceNumber: string | null;
  /** `vOrig`: net plus discount. */
  originalCents: number;
  /** `vDesc`. */
  discountCents: number;
  /** `vLiq`: the sum of the installments. */
  netCents: number;
  installments: NfeInstallment[];
}

/** What the customer sends. */
export interface NfeBillingInput {
  invoiceNumber?: string | null;
  /** Discount of the invoice (`vDesc`), up to 2 decimals. */
  discount?: number;
  installments: Array<{ dueDate: string; amount: number }>;
}

/** As it is stored with the payments: money as 2-place strings. */
export interface StoredNfeBilling {
  invoiceNumber: string | null;
  original: string;
  discount: string;
  net: string;
  installments: Array<{ number: string; dueDate: string; amount: string }>;
}

export const MAX_INSTALLMENTS = 120;

/** Normalizes the request: installments sorted by due date and numbered 001, 002... */
export function billingOf(
  input: NfeBillingInput | null | undefined,
): NfeBilling | undefined {
  if (!input || input.installments.length === 0) return undefined;
  const installments = input.installments
    .map((i) => ({ dueDate: i.dueDate.trim(), cents: toCents(i.amount) }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map((i, index) => ({
      number: String(index + 1).padStart(3, '0'),
      dueDate: i.dueDate,
      cents: i.cents,
    }));
  const netCents = installments.reduce((sum, i) => sum + i.cents, 0);
  const discountCents = toCents(input.discount ?? 0);
  const invoiceNumber = input.invoiceNumber?.trim();
  return {
    invoiceNumber: invoiceNumber ? invoiceNumber : null,
    originalCents: netCents + discountCents,
    discountCents,
    netCents,
    installments,
  };
}

export function storeBilling(billing: NfeBilling): StoredNfeBilling {
  return {
    invoiceNumber: billing.invoiceNumber,
    original: centsToString(billing.originalCents),
    discount: centsToString(billing.discountCents),
    net: centsToString(billing.netCents),
    installments: billing.installments.map((i) => ({
      number: i.number,
      dueDate: i.dueDate,
      amount: centsToString(i.cents),
    })),
  };
}

export function billingFromStore(
  stored: StoredNfeBilling | null | undefined,
): NfeBilling | undefined {
  if (!stored?.installments?.length) return undefined;
  return {
    invoiceNumber: stored.invoiceNumber,
    originalCents: toCents(stored.original),
    discountCents: toCents(stored.discount),
    netCents: toCents(stored.net),
    installments: stored.installments.map((i) => ({
      number: i.number,
      dueDate: i.dueDate,
      cents: toCents(i.amount),
    })),
  };
}
