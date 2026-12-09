import { BadRequestException } from '@nestjs/common';
import type { CustomerDirectory } from '../domain/customer-directory';
import { CustomerImportService } from './customer-import.service';

const csv = (lines: string[]) => Buffer.from(lines.join('\n'), 'utf8');
const scope = { tenantId: 't', environment: 'live' as const };

const SHEET = csv([
  'CPF/CNPJ;Nome;E-mail;Telefone',
  '11.222.333/0001-81;Acme Ltda;financeiro@acme.test;1199',
  '529.982.247-25;Maria;;',
  '123;;x;',
  '11222333000181;Acme Comércio;;',
]);

describe('CustomerImportService', () => {
  function build(existing: string[] = []) {
    const directory = {
      existingTaxIds: jest.fn().mockResolvedValue(new Set(existing)),
      importMany: jest.fn().mockResolvedValue({ created: 1, updated: 1 }),
    } as unknown as jest.Mocked<CustomerDirectory>;
    return { directory, service: new CustomerImportService(directory) };
  }
  const input = (
    bytes: Buffer,
    dryRun: boolean,
    fileName = 'clientes.csv',
  ) => ({
    scope,
    fileName,
    bytes,
    dryRun,
  });

  it('previews new, updated, invalid and repeated rows without saving', async () => {
    const { directory, service } = build(['52998224725']);
    const result = await service.import(input(SHEET, true));
    expect(directory.importMany).not.toHaveBeenCalled();
    expect(directory.existingTaxIds).toHaveBeenCalledWith(scope, [
      '11222333000181',
      '52998224725',
    ]);
    expect(result).toMatchObject({
      dryRun: true,
      totals: { rows: 4, created: 1, updated: 1, invalid: 1, duplicate: 1 },
      unknownColumns: ['Telefone'],
    });
    expect(result.rows.map((r) => [r.line, r.status])).toEqual([
      [2, 'duplicate'],
      [3, 'updated'],
      [4, 'invalid'],
      [5, 'created'],
    ]);
  });

  it('saves the valid rows, the last row of a document winning', async () => {
    const { directory, service } = build();
    const result = await service.import(input(SHEET, false));
    expect(result.dryRun).toBe(false);
    expect(
      directory.importMany.mock.calls[0][1].map((c) => [c.taxId, c.name]),
    ).toEqual([
      ['11222333000181', 'Acme Comércio'],
      ['52998224725', 'Maria'],
    ]);
  });

  it('asks for the required columns and maps whole-file problems', async () => {
    const { service } = build();
    await expect(
      service.import(input(csv(['Nome,Email', 'Ana,a@b.test']), true)),
    ).rejects.toMatchObject({
      response: {
        code: 'CUSTOMER_IMPORT_COLUMNS_MISSING',
        details: { missing: ['documento'] },
      },
    });
    await expect(
      service.import(input(csv(['cpf,nome']), true)),
    ).rejects.toMatchObject({
      response: { code: 'CUSTOMER_IMPORT_EMPTY' },
    });
    await expect(
      service.import(input(Buffer.from('x'), true, 'c.xlsx')),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
