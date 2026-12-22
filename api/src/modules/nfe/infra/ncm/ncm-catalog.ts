import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  NcmCatalog,
  type NcmCheck,
  type NcmEntry,
  type NcmSearchResult,
  type NcmSource,
} from '../../domain/fiscal/ncm-catalog.port';
import type { IbptFile } from '../ibpt/ibpt-table';

/** Folder of `ncm.json.gz`, when it is not the one next to this file (`NCM_DATA_DIR` sets it too). */
export const NCM_DATA_DIR = Symbol('NCM_DATA_DIR');
/** Folder of the IBPT tables, used when there is no NCM table (`IBPT_DATA_DIR` sets it too). */
export const NCM_IBPT_DIR = Symbol('NCM_IBPT_DIR');

/** What `scripts/update-ncm.mjs` writes. A row is `[code, description, heading, validFrom, validTo]`. */
export interface NcmFile {
  source: string;
  updatedAt: string;
  act: string;
  rows: [string, string, string, string, string][];
}

interface Loaded {
  source: NcmSource;
  updatedAt: string | null;
  entries: NcmEntry[];
  byCode: Map<string, NcmEntry>;
  /** Folded text (no accents, lower case) of each entry, in the same order. */
  folded: string[];
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * The NCM table, read once from local files: `ncm.json.gz` (official table of the Siscomex, with the
 * validity of each code) or, when it was never installed, the descriptions of the IBPT tables (any UF:
 * the NCMs are the same). Nothing is fetched from the network.
 */
@Injectable()
export class FileNcmCatalog extends NcmCatalog {
  private readonly logger = new Logger(FileNcmCatalog.name);
  private loaded: Promise<Loaded | null> | null = null;
  private readonly dir: string;
  private readonly ibptDir: string;

  constructor(
    @Optional() @Inject(NCM_DATA_DIR) dir?: string,
    @Optional() @Inject(NCM_IBPT_DIR) ibptDir?: string,
  ) {
    super();
    this.dir = dir ?? process.env.NCM_DATA_DIR ?? join(__dirname, 'data');
    this.ibptDir =
      ibptDir ??
      process.env.IBPT_DATA_DIR ??
      join(__dirname, '..', 'ibpt', 'data');
  }

  async search(query: string, limit: number): Promise<NcmSearchResult> {
    const table = await this.table();
    if (!table) return { status: 'unavailable', items: [] };
    const text = query.trim();
    const digits = text.replace(/[.\s-]/g, '');
    let items: NcmEntry[];
    if (/^\d{2,8}$/.test(digits)) {
      items = table.entries.filter((e) => e.code.startsWith(digits));
    } else {
      const words = fold(text)
        .split(/\s+/)
        .filter((w) => w.length > 1);
      items = words.length
        ? table.entries.filter((_, i) =>
            words.every((w) => table.folded[i].includes(w)),
          )
        : [];
    }
    return {
      status: 'ok',
      source: table.source,
      updatedAt: table.updatedAt,
      items: items.slice(0, limit),
    };
  }

  async check(code: string, today: string): Promise<NcmCheck> {
    const table = await this.table();
    if (!table) return { status: 'unavailable' };
    const entry = table.byCode.get(code.replace(/\D/g, ''));
    if (!entry) return { status: 'not_found' };
    if (entry.validTo && entry.validTo < today)
      return { status: 'expired', entry };
    return { status: 'valid', entry };
  }

  private table(): Promise<Loaded | null> {
    this.loaded ??= this.load();
    return this.loaded;
  }

  private async load(): Promise<Loaded | null> {
    return (await this.fromSiscomex()) ?? (await this.fromIbpt());
  }

  private async fromSiscomex(): Promise<Loaded | null> {
    let file: NcmFile;
    try {
      const bytes = await readFile(join(this.dir, 'ncm.json.gz'));
      file = JSON.parse(gunzipSync(bytes).toString('utf8')) as NcmFile;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        this.logger.error('NCM table could not be read', error);
      return null;
    }
    const entries = file.rows.map(
      ([code, description, heading, validFrom, validTo]): NcmEntry => ({
        code,
        description,
        heading: heading || null,
        validFrom: validFrom || null,
        validTo: validTo || null,
      }),
    );
    return this.index('siscomex', file.updatedAt || null, entries);
  }

  private async fromIbpt(): Promise<Loaded | null> {
    let names: string[];
    try {
      names = (await readdir(this.ibptDir))
        .filter((n) => /^ibpt-[A-Z]{2}\.json\.gz$/.test(n))
        .sort();
    } catch {
      return null;
    }
    if (names.length === 0) return null;
    try {
      const bytes = await readFile(join(this.ibptDir, names[0]));
      const file = JSON.parse(gunzipSync(bytes).toString('utf8')) as IbptFile;
      const seen = new Set<string>();
      const entries: NcmEntry[] = [];
      for (const row of file.rows) {
        if (row[2] !== '0' || row[1] !== '' || seen.has(row[0])) continue;
        seen.add(row[0]);
        entries.push({
          code: row[0],
          description: row[3],
          heading: null,
          validFrom: null,
          validTo: null,
        });
      }
      return this.index('ibpt', file.version || null, entries);
    } catch (error) {
      this.logger.error(
        'IBPT table could not be read for the NCM search',
        error,
      );
      return null;
    }
  }

  private index(
    source: NcmSource,
    updatedAt: string | null,
    entries: NcmEntry[],
  ): Loaded {
    return {
      source,
      updatedAt,
      entries,
      byCode: new Map(entries.map((e) => [e.code, e])),
      folded: entries.map((e) =>
        fold(`${e.code} ${e.description} ${e.heading ?? ''}`),
      ),
    };
  }
}
