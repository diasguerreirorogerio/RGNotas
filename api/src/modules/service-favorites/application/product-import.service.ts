import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Decimal } from '@/shared/types/money';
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
import { MAX_PURCHASE_FILES, readPurchaseXml } from '../domain/purchase-xml';
import type { PurchaseFile } from '../domain/purchase-xml';
import { IServiceFavoriteRepository } from '../domain/service-favorite';
import type { NewServiceFavorite } from '../domain/service-favorite';
import { MAX_PRODUCTS_PER_COMPANY } from './service-favorites.service';

export type ProductImportRowStatus =
  'created' | 'updated' | 'invalid' | 'duplicate';

export interface ProductImportRow {
  line: number;
  /** Purchase XML only: the file and the item of the note this row came from. */
  source?: { file: string; item: number };
  status: ProductImportRowStatus;
  description: string | null;
  code: string | null;
  ncm: string | null;
  cfop: string | null;
  unit: string | null;
  unitPrice: number | null;
  /** Purchase XML with `addToStock`: quantity this row adds to the stock. */
  stockAdd?: number;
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
  /** Purchase XML only: what each file was. */
  files?: PurchaseFile[];
}

export interface ProductImportInput {
  companyId: string;
  tenantId: string;
  fileName: string;
  bytes: Buffer;
  dryRun: boolean;
}

export interface PurchaseImportInput {
  companyId: string;
  tenantId: string;
  /** CNPJ of the company, to tell notes bought by someone else. */
  companyTaxId: string;
  files: Array<{ name: string; bytes: Buffer }>;
  /** Added to the purchase price to make the sale price (percent, 0 keeps it). */
  markupPercent: number;
  /** Adds the quantity bought to the stock of each product (and starts tracking it). */
  addToStock?: boolean;
  dryRun: boolean;
}

type SourceRow = {
  line: number;
  source?: { file: string; item: number };
  /** Purchase XML with `addToStock`: quantity bought and the note it came from. */
  stock?: { quantity: number; note: string };
  cells: Partial<Record<ProductColumn, string>>;
};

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
    return this.process(input, sheet.rows, sheet.unknownColumns);
  }

  /** The items of purchase NF-e XMLs become products, with the same preview and rules as the spreadsheet. */
  async importXml(input: PurchaseImportInput): Promise<ProductImportResult> {
    if (input.files.length === 0) throw new ImportFileInvalidError();
    if (input.files.length > MAX_PURCHASE_FILES)
      throw new BadRequestException({
        code: 'PRODUCT_XML_TOO_MANY_FILES',
        message: `Send up to ${MAX_PURCHASE_FILES} XML files at a time`,
      });
    const size = input.files.reduce((sum, f) => sum + f.bytes.length, 0);
    if (size > MAX_IMPORT_BYTES) throw new ImportFileTooLargeError();
    if (input.files.some((f) => !/\.xml$/i.test(f.name)))
      throw new BadRequestException({
        code: 'PRODUCT_XML_FILE_INVALID',
        message: 'Send .xml files of NF-e',
      });

    const files: PurchaseFile[] = [];
    const rows: SourceRow[] = [];
    for (const { name, bytes } of input.files) {
      const read = readPurchaseXml(
        name,
        bytes,
        input.companyTaxId,
        input.markupPercent,
      );
      files.push(read.file);
      const note = read.file.number ? `NF-e ${read.file.number}` : name;
      for (const item of read.items) {
        const quantity = Number(item.quantity);
        rows.push({
          line: rows.length + 1,
          source: { file: name, item: item.item },
          cells: item.cells,
          ...(input.addToStock && Number.isFinite(quantity) && quantity > 0
            ? { stock: { quantity, note } }
            : {}),
        });
      }
    }
    if (rows.length === 0)
      throw new BadRequestException({
        code: 'PRODUCT_XML_NO_ITEMS',
        message: 'No NF-e item was found in the files',
        details: { files },
      });
    if (rows.length > MAX_PRODUCT_SHEET_ROWS)
      throw new BadRequestException({
        code: 'PRODUCT_IMPORT_TOO_MANY_ROWS',
        message: `The files have more than ${MAX_PRODUCT_SHEET_ROWS} items`,
      });
    return { ...(await this.process(input, rows, [])), files };
  }

  private async process(
    input: { companyId: string; tenantId: string; dryRun: boolean },
    sourceRows: SourceRow[],
    unknownColumns: string[],
  ): Promise<ProductImportResult> {
    const rows: ProductImportRow[] = [];
    // The last row with a description wins, as saving one by hand would update it.
    const valid = new Map<
      string,
      { row: ProductImportRow; product: NewServiceFavorite }
    >();
    // Quantities bought add up even when the same product comes in many notes.
    const bought = new Map<string, { quantity: Decimal; notes: Set<string> }>();
    for (const { line, source, stock, cells } of sourceRows) {
      const read = readProductRow(cells);
      const where = source ? { source } : {};
      if (!read.ok) {
        rows.push({
          line,
          ...where,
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
        ...where,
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
      if (stock) {
        const sum = bought.get(key) ?? {
          quantity: new Decimal(0),
          notes: new Set<string>(),
        };
        sum.quantity = sum.quantity.plus(stock.quantity);
        sum.notes.add(stock.note);
        bought.set(key, sum);
        row.stockAdd = stock.quantity;
      }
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
      unknownColumns,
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
      [...valid.entries()].map(([key, entry]) => {
        const sum = bought.get(key);
        if (!sum) return entry.product;
        return {
          ...entry.product,
          stockAdd: Number(sum.quantity.toFixed(4)),
          stockNote: `Compra: ${[...sum.notes].join(', ')}`,
        };
      }),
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
