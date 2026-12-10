import { BadRequestException, Injectable } from '@nestjs/common';
import { MAX_IMPORT_BYTES } from '@/modules/import/domain/import';
import {
  ImportError,
  ImportFileInvalidError,
  ImportFileTooLargeError,
} from '@/modules/import/domain/import-error';
import { parseSpreadsheet } from '@/modules/import/domain/parse-spreadsheet';
import type { ParsedSheet } from '@/modules/import/domain/parse-spreadsheet';
import { CustomerDirectory } from '../domain/customer-directory';
import type { CustomerScope } from '../domain/customer-directory';
import {
  MAX_CUSTOMER_SHEET_ROWS,
  customerColumnFor,
  readCustomerRow,
} from '../domain/customer-sheet';
import type {
  CustomerColumn,
  CustomerRowError,
  ImportedCustomer,
} from '../domain/customer-sheet';

export type CustomerImportRowStatus =
  'created' | 'updated' | 'invalid' | 'duplicate';

export interface CustomerImportRow {
  line: number;
  status: CustomerImportRowStatus;
  taxId: string | null;
  name: string | null;
  email: string | null;
  hasAddress: boolean;
  errors: CustomerRowError[];
}

export interface CustomerImportResult {
  /** True when nothing was saved: the answer is only the preview. */
  dryRun: boolean;
  totals: {
    rows: number;
    created: number;
    updated: number;
    invalid: number;
    duplicate: number;
  };
  unknownColumns: string[];
  rows: CustomerImportRow[];
}

const REQUIRED_COLUMNS: CustomerColumn[] = ['documento', 'nome'];

const FILE_ERRORS: Record<string, string> = {
  ERROR_IMPORT_EMPTY: 'CUSTOMER_IMPORT_EMPTY',
  ERROR_IMPORT_TOO_MANY_ROWS: 'CUSTOMER_IMPORT_TOO_MANY_ROWS',
  ERROR_IMPORT_UNREADABLE: 'CUSTOMER_IMPORT_UNREADABLE',
};

/** Saved customers from a spreadsheet: checked first (dry run), then saved at once. */
@Injectable()
export class CustomerImportService {
  constructor(private readonly customers: CustomerDirectory) {}

  async import(input: {
    scope: CustomerScope;
    fileName: string;
    bytes: Buffer;
    dryRun: boolean;
  }): Promise<CustomerImportResult> {
    const sheet = await this.read(input.fileName, input.bytes);
    const missing = REQUIRED_COLUMNS.filter(
      (column) => !sheet.columns.includes(column),
    );
    if (missing.length > 0)
      throw new BadRequestException({
        code: 'CUSTOMER_IMPORT_COLUMNS_MISSING',
        message: `The spreadsheet needs the columns ${missing.join(', ')}`,
        details: { missing },
      });

    const rows: CustomerImportRow[] = [];
    // The last row of a document wins.
    const valid = new Map<
      string,
      { row: CustomerImportRow; customer: ImportedCustomer }
    >();
    for (const { line, cells } of sheet.rows) {
      const read = readCustomerRow(cells);
      if (!read.ok) {
        rows.push({
          line,
          status: 'invalid',
          taxId: cells.documento?.trim() || null,
          name: cells.nome?.trim() || null,
          email: cells.email?.trim() || null,
          hasAddress: false,
          errors: read.errors,
        });
        continue;
      }
      const { customer } = read;
      const row: CustomerImportRow = {
        line,
        status: 'created',
        taxId: customer.taxId,
        name: customer.name,
        email: customer.email,
        hasAddress: Boolean(customer.address),
        errors: [],
      };
      const earlier = valid.get(customer.taxId);
      if (earlier) earlier.row.status = 'duplicate';
      valid.set(customer.taxId, { row, customer });
      rows.push(row);
    }

    const saved = await this.customers.existingTaxIds(input.scope, [
      ...valid.keys(),
    ]);
    let created = 0;
    for (const [taxId, { row }] of valid) {
      if (saved.has(taxId)) row.status = 'updated';
      else created += 1;
    }
    const count = (status: CustomerImportRowStatus) =>
      rows.filter((row) => row.status === status).length;
    const result: CustomerImportResult = {
      dryRun: true,
      totals: {
        rows: rows.length,
        created,
        updated: count('updated'),
        invalid: count('invalid'),
        duplicate: count('duplicate'),
      },
      unknownColumns: sheet.unknownColumns,
      rows,
    };
    if (input.dryRun || valid.size === 0) return result;
    await this.customers.importMany(
      input.scope,
      [...valid.values()].map((entry) => entry.customer),
    );
    return { ...result, dryRun: false };
  }

  private async read(
    fileName: string,
    bytes: Buffer,
  ): Promise<ParsedSheet<CustomerColumn>> {
    const extension = /\.(csv|xlsx)$/i.exec(fileName)?.[1]?.toLowerCase();
    if (extension !== 'csv' && extension !== 'xlsx')
      throw new ImportFileInvalidError();
    if (bytes.length > MAX_IMPORT_BYTES) throw new ImportFileTooLargeError();
    try {
      return await parseSpreadsheet(bytes, extension, {
        columnFor: customerColumnFor,
        maxRows: MAX_CUSTOMER_SHEET_ROWS,
      });
    } catch (error) {
      if (error instanceof ImportError)
        throw new BadRequestException({
          code: FILE_ERRORS[error.code] ?? 'CUSTOMER_IMPORT_UNREADABLE',
          message: error.message,
        });
      throw error;
    }
  }
}
