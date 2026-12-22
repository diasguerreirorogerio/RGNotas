import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

/** Someone who sells at the counter, with the commission rate on what they sell. */
export interface Salesperson {
  id: string;
  companyId: string;
  name: string;
  /** Percent, decimal text with two places (`"2.50"`). */
  commissionPercent: string;
  active: boolean;
  /** The member this salesperson signs in as in the sales app (RG Vendas); lowercase. */
  memberEmail: string | null;
  /** Largest discount over the price of the day, percent text; null = no limit. */
  maxDiscountPercent: string | null;
  monthlyGoalCents: number | null;
  createdAt: Date;
}

export interface SalespersonScope {
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
}

export interface SalespersonInput {
  name: string;
  commissionPercent: string;
  active?: boolean;
  /** The sales team's fields; left out, an edit keeps the saved ones. */
  memberEmail?: string | null;
  maxDiscountPercent?: string | null;
  monthlyGoalCents?: number | null;
}

/** Another salesperson of the company already signs in with this e-mail. */
export class SalespersonEmailInUseError extends Error {}

/** What one salesperson sold in a period: authorized notes only, cancelled ones left out. */
export interface SalespersonSales {
  salespersonId: string;
  notes: number;
  /** Sum of the notes' vNF, two places. */
  total: string;
}

export interface CommissionLine {
  salespersonId: string;
  name: string;
  commissionPercent: string;
  active: boolean;
  notes: number;
  total: string;
  /** total × percent ÷ 100, rounded half up to the cent. */
  commission: string;
}

export abstract class SalespeopleRepository {
  abstract list(scope: SalespersonScope): Promise<Salesperson[]>;
  abstract create(
    scope: SalespersonScope,
    input: SalespersonInput,
  ): Promise<Salesperson>;
  /** Null when it is not a salesperson of this company. */
  abstract update(
    scope: SalespersonScope,
    id: string,
    input: SalespersonInput,
  ): Promise<Salesperson | null>;
  /**
   * Links a note of the same company and environment to an active salesperson. A note already linked
   * keeps its salesperson. False when the salesperson or the note is not found.
   */
  abstract link(
    scope: SalespersonScope,
    salespersonId: string,
    nfeDocumentId: string,
  ): Promise<boolean>;
  /** Authorized notes per salesperson, by authorization time in [from, to). */
  abstract sales(
    scope: SalespersonScope,
    from: Date,
    to: Date,
  ): Promise<SalespersonSales[]>;
}

/** Cents of a decimal text with up to two places. */
function cents(value: string): bigint {
  const [whole, fraction = ''] = value.trim().split('.');
  return BigInt(whole || '0') * 100n + BigInt(`${fraction}00`.slice(0, 2));
}

function decimal(centsValue: bigint): string {
  const whole = centsValue / 100n;
  const rest = (centsValue % 100n).toString().padStart(2, '0');
  return `${whole}.${rest}`;
}

/** total × percent ÷ 100 in exact integers, half up to the cent. */
export function commissionOf(total: string, percent: string): string {
  const product = cents(total) * cents(percent); // cents × hundredths of a percent
  return decimal((product + 5000n) / 10000n);
}

/** The month (`YYYY-MM`) as the instants it starts and ends in São Paulo time (UTC-3, no DST since 2019). */
export function monthRange(month: string): { from: Date; to: Date } | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const index = Number(match[2]) - 1;
  const from = new Date(Date.UTC(year, index, 1, 3));
  const to = new Date(Date.UTC(year, index + 1, 1, 3));
  return { from, to };
}

/** One line per salesperson (with no sales too), the ones who sold most first. */
export function commissionReport(
  people: Salesperson[],
  sales: SalespersonSales[],
): CommissionLine[] {
  const bySeller = new Map(sales.map((row) => [row.salespersonId, row]));
  return people
    .map((person): CommissionLine => {
      const sold = bySeller.get(person.id);
      const total = sold?.total ?? '0.00';
      return {
        salespersonId: person.id,
        name: person.name,
        commissionPercent: person.commissionPercent,
        active: person.active,
        notes: sold?.notes ?? 0,
        total,
        commission: commissionOf(total, person.commissionPercent),
      };
    })
    .filter((line) => line.active || line.notes > 0)
    .sort(
      (a, b) =>
        Number(cents(b.total) - cents(a.total)) || a.name.localeCompare(b.name),
    );
}
