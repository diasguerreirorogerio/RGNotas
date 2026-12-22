import { XMLParser } from 'fast-xml-parser';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

export type PayableStatus = 'open' | 'paid' | 'cancelled';
export const PAYABLE_STATUSES: readonly PayableStatus[] = [
  'open',
  'paid',
  'cancelled',
];

/** One installment the company owes a supplier. */
export interface Payable {
  id: string;
  companyId: string;
  /** The purchase note it came from; null when typed by hand. */
  purchaseNoteId: string | null;
  /** `nDup` of the note, or what was typed. */
  installment: string | null;
  supplierTaxId: string | null;
  supplierName: string;
  description: string | null;
  /** `YYYY-MM-DD`. */
  dueDate: string;
  /** Decimal text, two places. */
  amount: string;
  status: PayableStatus;
  paidAt: Date | null;
  createdAt: Date;
}

export interface PayableScope {
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
}

export interface NewPayable {
  purchaseNoteId?: string | null;
  installment?: string | null;
  supplierTaxId?: string | null;
  supplierName: string;
  description?: string | null;
  dueDate: string;
  amount: string;
}

export interface PayableQuery {
  status?: PayableStatus;
  /** `YYYY-MM-DD`, inclusive. */
  dueFrom?: string;
  dueTo?: string;
}

/** A purchase note with its full XML, read to find the installments. */
export interface NoteWithXml {
  id: string;
  issuerTaxId: string;
  issuerName: string;
  accessKey: string;
  fullXml: string;
}

export abstract class PayablesRepository {
  abstract list(scope: PayableScope, query: PayableQuery): Promise<Payable[]>;
  abstract create(scope: PayableScope, input: NewPayable): Promise<Payable>;
  /** Inserts the installments not yet there (same note and `nDup`); answers how many were new. */
  abstract createMissing(
    scope: PayableScope,
    inputs: NewPayable[],
  ): Promise<number>;
  abstract setStatus(
    scope: PayableScope,
    id: string,
    status: PayableStatus,
    paidAt: Date | null,
  ): Promise<Payable | null>;
  /** The purchase notes of the company with the full XML, newest first, at most `limit`. */
  abstract notesWithXml(
    scope: PayableScope,
    limit: number,
  ): Promise<NoteWithXml[]>;
}

export interface Installment {
  number: string;
  /** `YYYY-MM-DD`. */
  dueDate: string;
  /** Two places. */
  amount: string;
}

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  parseTagValue: false,
  isArray: (name) => name === 'dup',
});

/**
 * The installments (`cobr/dup`: `nDup`, `dVenc`, `vDup`) of a received NF-e (`nfeProc` or `NFe`).
 * A note without `cobr` (paid at once) has none.
 */
export function installmentsOf(xml: string): Installment[] {
  interface NfeShape {
    infNFe?: { cobr?: { dup?: Array<Record<string, unknown>> } };
  }
  const doc = parser.parse(xml) as {
    nfeProc?: { NFe?: NfeShape };
    NFe?: NfeShape;
  };
  const nfe = doc.nfeProc?.NFe ?? doc.NFe;
  const dups = nfe?.infNFe?.cobr?.dup ?? [];
  const text = (value: unknown) =>
    typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return dups.flatMap((dup, index) => {
    const dueDate = text(dup.dVenc);
    const amount = Number(text(dup.vDup));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !(amount > 0)) return [];
    return [
      {
        number: (text(dup.nDup) || String(index + 1).padStart(3, '0')).slice(
          0,
          60,
        ),
        dueDate,
        amount: amount.toFixed(2),
      },
    ];
  });
}
