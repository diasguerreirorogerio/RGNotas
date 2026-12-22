import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

export type PortalDocumentKind = 'nfse' | 'nfe' | 'nfce';

export interface CustomerPortalLink {
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
  /** CPF (11) or CNPJ (14, alphanumeric allowed), without punctuation. */
  taxId: string;
  tokenHash: string;
  tokenCiphertext: string;
}

/** A note issued to the customer, as the page lists it. */
export interface PortalDocument {
  kind: PortalDocumentKind;
  id: string;
  number: string | null;
  issuedAt: Date | null;
  amountCents: number;
  status: 'authorized' | 'cancelled';
}

/** What the customer still owes on a note, with the ways to pay that were already made. */
export interface PortalReceivable {
  documentId: string;
  documentType: PortalDocumentKind;
  documentNumber: string | null;
  amountCents: number;
  /** YYYY-MM-DD. */
  dueDate: string;
  pixBrCode: string | null;
  pixPaymentLink: string | null;
  billetBarcode: string | null;
  billetLink: string | null;
}

export interface PortalCustomerData {
  companyName: string;
  customerName: string | null;
  documents: PortalDocument[];
  receivables: PortalReceivable[];
}

/** Only CPF or CNPJ: digits, and the letters of the alphanumeric CNPJ. */
export function cleanTaxId(value: string): string | null {
  const text = value.replace(/[.\s/-]/g, '').toUpperCase();
  return /^[0-9A-Z]{11,14}$/.test(text) &&
    (text.length === 11 || text.length === 14)
    ? text
    : null;
}

export abstract class CustomerPortalRepository {
  abstract findActive(
    tenantId: string,
    companyId: string,
    taxId: string,
  ): Promise<CustomerPortalLink | null>;
  /** False when another link was stored first for the same customer (a race). */
  abstract insert(link: CustomerPortalLink): Promise<boolean>;
  abstract revokeActive(
    tenantId: string,
    companyId: string,
    taxId: string,
  ): Promise<void>;
  /** The token is the credential: this lookup runs as the system. A revoked link is not found. */
  abstract findActiveByTokenHash(
    tokenHash: string,
  ): Promise<CustomerPortalLink | null>;
  /**
   * What the page shows: the authorized and cancelled notes issued to the customer by the company in
   * the environment of the link (the last 24 months, newest first, at most `limit`) and what is open.
   */
  abstract customerData(
    link: CustomerPortalLink,
    since: Date,
    limit: number,
  ): Promise<PortalCustomerData | null>;
}
