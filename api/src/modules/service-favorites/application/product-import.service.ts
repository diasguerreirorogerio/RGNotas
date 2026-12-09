import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { MAX_IMPORT_BYTES } from '@/modules/import/domain/import';
import {
  ImportError,
  ImportFileInvalidError,
  ImportFileTooLargeError,
} from '@/modules/import/domain/import-error';
import { parseSpreadsheet } from '@/modules/import/domain/parse-spreadsheet';
import type { ParsedSheet } from '@/modules/import/domain/parse-spreadsheet';
import {
  MAX_PRODUCT_SHEET_ROWS,
  productColumnFor,
  readProductRow,
} from '../domain/product-sheet';
import type { ProductColumn, ProductRowError } from '../domain/product-sheet';
import { IServiceFavoriteRepository } from '../domain/service-favorite';
import type { NewServiceFavorite } from '../domain/service-favorite';
import { MAX_PRODUCTS_PER_COMPANY } from './service-favorites.service';

export type ProductImportRowStatus =
  'created' | 'updated' | 'invalid' | 'duplicate';

export interface ProductImportRow {
  line: number;
  status: ProductImportRowStatus;
  description: string | null;
  code: string | null;
  ncm: string | null;
  cfop: string | null;
  unit: string | null;
  unitPrice: number | null;
  errors: ProductRowError[];
}

export interface ProductImportResult {
  /** True when nothing was saved: the answer is only the preview. */
  dryRun: boolean;
  totals: {
    rows: number;
    created: number;
    updated: number;
    invalid: number;
    duplicate: number;
  };
  /** Products the company has before the import, and how many it may hold. */
  existing: number;
  limit: number;
  /** The new products would pass the limit; saving answers PRODUCT_FAVORITES_LIMIT. */
  overLimit: boolean;
  unknownColumns: string[];
  rows: ProductImportRow[];
}

export interface ProductImportInput {
  companyId: string;
  tenantId: string;
  fileName: string;
  bytes: Buffer;
  dryRun: boolean;
}

const REQUIRED_COLUMNS: ProductColumn[] = ['descricao', 'ncm', 'preco'];

/** Whole-file problems of the invoice reader, under product codes. */
const FILE_ERRORS: Record<string, string> = {
  ERROR_IMPORT_EMPTY: 'PRODUCT_IMPORT_EMPTY',
  ERROR_IMPORT_TOO_MANY_ROWS: 'PRODUCT_IMPORT_TOO_MANY_ROWS',
  ERROR_IMPORT_UNREADABLE: 'PRODUCT_IMPORT_UNREADABLE',
};

@Injectable()
export class ProductImportService {
  constructor(private readonly favorites: IServiceFavoriteRepository) {}

  async import(input: ProductImportInput): Promise<ProductImportResult> {
    const sheet = await this.read(input.fileName, input.bytes);
    const missing = REQUIRED_COLUMNS.filter(
      (column) => !sheet.columns.includes(column),
    );
    if (missing.length > 0)
      throw new BadRequestException({
        code: 'PRODUCT_IMPORT_COLUMNS_MISSING',
        message: `The spreadsheet needs the columns ${missing.join(', ')}`,
        details: { missing },
      });

    const rows: ProductImportRow[] = [];
    // The last row with a description wins, as saving one by hand would update it.
    const valid = new Map<
      string,
      { row: ProductImportRow; product: NewServiceFavorite }
    >();
    for (const { line, cells } of sheet.rows) {
      const read = readProductRow(cells);
      if (!read.ok) {
        rows.push({
          line,
          status: 'invalid',
          description: cells.descricao?.trim() || null,
          code: cells.codigo?.trim() || null,
          ncm: cells.ncm?.trim() || null,
          cfop: cells.cfop?.trim() || null,
          unit: cells.unidade?.trim() || null,
          unitPrice: null,
          errors: read.errors,
        });
        continue;
      }
      const product = read.product;
      const row: ProductImportRow = {
        line,
        status: 'created',
        description: product.description,
        code: product.code || null,
        ncm: product.ncm ?? null,
        cfop: product.cfop ?? null,
        unit: product.unit ?? null,
        unitPrice: product.unitPrice ?? null,
        errors: [],
      };
      const key = product.description.toLowerCase();
      const earlier = valid.get(key);
      if (earlier) earlier.row.status = 'duplicate';
      valid.set(key, { row, product });
      rows.push(row);
    }

    const existing = await this.favorites.list(
      input.companyId,
      input.tenantId,
      'product',
    );
    const saved = new Set(existing.map((p) => p.description.toLowerCase()));
    let created = 0;
    for (const [key, { row }] of valid) {
      if (saved.has(key)) row.status = 'updated';
      else created += 1;
    }
    const overLimit = existing.length + created > MAX_PRODUCTS_PER_COMPANY;
    const count = (status: ProductImportRowStatus) =>
      rows.filter((row) => row.status === status).length;
    const result: ProductImportResult = {
      dryRun: true,
      totals: {
        rows: rows.length,
        created,
        updated: count('updated'),
        invalid: count('invalid'),
        duplicate: count('duplicate'),
      },
      existing: existing.length,
      limit: MAX_PRODUCTS_PER_COMPANY,
      overLimit,
      unknownColumns: sheet.unknownColumns,
      rows,
    };
    if (input.dryRun || valid.size === 0) return result;

    if (overLimit)
      throw new ConflictException({
        code: 'PRODUCT_FAVORITES_LIMIT',
        message: `A company can have up to ${MAX_PRODUCTS_PER_COMPANY} saved products`,
      });
    await this.favorites.saveProducts(
      input.companyId,
      input.tenantId,
      [...valid.values()].map((entry) => entry.product),
    );
    return { ...result, dryRun: false };
  }

  private async read(
    fileName: string,
    bytes: Buffer,
  ): Promise<ParsedSheet<ProductColumn>> {
    const extension = /\.(csv|xlsx)$/i.exec(fileName)?.[1]?.toLowerCase();
    if (extension !== 'csv' && extension !== 'xlsx')
      throw new ImportFileInvalidError();
    if (bytes.length > MAX_IMPORT_BYTES) throw new ImportFileTooLargeError();
    try {
      return await parseSpreadsheet(bytes, extension, {
        columnFor: productColumnFor,
        maxRows: MAX_PRODUCT_SHEET_ROWS,
      });
    } catch (error) {
      if (error instanceof ImportError)
        throw new BadRequestException({
          code: FILE_ERRORS[error.code] ?? 'PRODUCT_IMPORT_UNREADABLE',
          message: error.message,
        });
      throw error;
    }
  }
}
