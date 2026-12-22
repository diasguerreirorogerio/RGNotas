/**
 * The monthly report of gross revenue of a MEI (Relatório Mensal das Receitas Brutas): for each month,
 * what was sold with and without a note, in three activities: resale of goods (commerce), goods the
 * MEI produced (industry) and services. The MEI keeps it signed with the notes of the month; the
 * twelve months add up to the yearly declaration (DASN-SIMEI).
 */
export type MeiActivity = 'commerce' | 'industry' | 'services';

export const MEI_ACTIVITIES: readonly MeiActivity[] = [
  'commerce',
  'industry',
  'services',
];

export type MeiActivityCents = Record<MeiActivity, number>;

export interface MeiReportMonth {
  /** 1 to 12. */
  month: number;
  withNote: MeiActivityCents;
  withoutNote: MeiActivityCents;
  total: number;
}

export interface MeiReport {
  year: number;
  months: MeiReportMonth[];
  totals: {
    withNote: MeiActivityCents;
    withoutNote: MeiActivityCents;
    total: number;
  };
}

/**
 * CFOPs of goods the company produced (sale of own production): the last three digits 101, 103, 105,
 * 109, 111, 113, 116, 118, 122, 124, 125, 401 and 402. Every other sale CFOP is resale (commerce).
 * [não verificado: confirme com o contador a separação entre comércio e indústria].
 */
const INDUSTRY_CFOP_ENDINGS = new Set([
  '101',
  '103',
  '105',
  '109',
  '111',
  '113',
  '116',
  '118',
  '122',
  '124',
  '125',
  '401',
  '402',
]);

export function isIndustryCfop(cfop: string): boolean {
  return INDUSTRY_CFOP_ENDINGS.has(cfop.trim().slice(1));
}

export const zeroActivities = (): MeiActivityCents => ({
  commerce: 0,
  industry: 0,
  services: 0,
});

const sum = (a: MeiActivityCents, b: MeiActivityCents): MeiActivityCents => ({
  commerce: a.commerce + b.commerce,
  industry: a.industry + b.industry,
  services: a.services + b.services,
});

const totalOf = (a: MeiActivityCents) => a.commerce + a.industry + a.services;

/** The twelve months of the year, with zeros where nothing was sold. */
export function buildMeiReport(
  year: number,
  withNote: ReadonlyMap<number, MeiActivityCents>,
  withoutNote: ReadonlyMap<number, MeiActivityCents>,
): MeiReport {
  const months = Array.from({ length: 12 }, (_, index): MeiReportMonth => {
    const month = index + 1;
    const noted = withNote.get(month) ?? zeroActivities();
    const unnoted = withoutNote.get(month) ?? zeroActivities();
    return {
      month,
      withNote: noted,
      withoutNote: unnoted,
      total: totalOf(noted) + totalOf(unnoted),
    };
  });
  const totalWithNote = months.reduce(
    (acc, m) => sum(acc, m.withNote),
    zeroActivities(),
  );
  const totalWithoutNote = months.reduce(
    (acc, m) => sum(acc, m.withoutNote),
    zeroActivities(),
  );
  return {
    year,
    months,
    totals: {
      withNote: totalWithNote,
      withoutNote: totalWithoutNote,
      total: totalOf(totalWithNote) + totalOf(totalWithoutNote),
    },
  };
}

export abstract class MeiReportRepository {
  /** The company is of the workspace and is live (the report counts only notes with fiscal value). */
  abstract companyIsLive(tenantId: string, companyId: string): Promise<boolean>;
  /**
   * What was sold with a note, per month (America/Sao_Paulo), live only, authorized (a cancelled note
   * does not count): NFS-e (RGNotas's and the portal's) are services; NF-e and NFC-e of sale split
   * their items by CFOP into commerce and industry. Devoluções (entrada) are left out.
   */
  abstract withNote(
    tenantId: string,
    companyId: string,
    year: number,
    cancelEventTypes: readonly string[],
  ): Promise<Map<number, MeiActivityCents>>;
  abstract withoutNote(
    tenantId: string,
    companyId: string,
    year: number,
  ): Promise<Map<number, MeiActivityCents>>;
  abstract setWithoutNote(
    tenantId: string,
    companyId: string,
    year: number,
    month: number,
    cents: MeiActivityCents,
  ): Promise<void>;
}
