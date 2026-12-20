/** One NCM of the catalog: the 8 digits, what it is, and when it is valid. */
export interface NcmEntry {
  code: string;
  description: string;
  /** Description of the position (the first 4 digits), when the catalog knows it. */
  heading: string | null;
  /** YYYY-MM-DD; null when the source does not say (the IBPT table). */
  validFrom: string | null;
  validTo: string | null;
}

export type NcmSource = 'siscomex' | 'ibpt';

export type NcmSearchResult =
  | {
      status: 'ok';
      source: NcmSource;
      updatedAt: string | null;
      items: NcmEntry[];
    }
  /** Neither the NCM table nor the IBPT tables are installed. */
  | { status: 'unavailable'; items: [] };

export type NcmCheck =
  | { status: 'valid'; entry: NcmEntry }
  /** Valid until a day that has passed (the Siscomex table says so). */
  | { status: 'expired'; entry: NcmEntry }
  | { status: 'not_found' }
  | { status: 'unavailable' };

/** The NCM table: search by code or words, and the check of one code. Read only from local files. */
export abstract class NcmCatalog {
  abstract search(query: string, limit: number): Promise<NcmSearchResult>;
  abstract check(code: string, today: string): Promise<NcmCheck>;
}
