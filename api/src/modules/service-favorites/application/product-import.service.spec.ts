import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  ImportFileInvalidError,
  ImportFileTooLargeError,
} from '@/modules/import/domain/import-error';
import type {
  IServiceFavoriteRepository,
  ServiceFavorite,
} from '../domain/service-favorite';
import { ProductImportService } from './product-import.service';
import { MAX_PRODUCTS_PER_COMPANY } from './service-favorites.service';

const saved = (description: string): ServiceFavorite => ({
  id: `id-${description}`,
  tenantId: 't',
  companyId: 'c',
  kind: 'product',
  label: description,
  description,
  serviceCode: null,
  amountCents: null,
  municipalityCode: null,
  code: null,
  gtin: null,
  ncm: '61091000',
  cest: null,
  cfop: null,
  unit: 'UN',
  unitPrice: 10,
  csosn: null,
  origin: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
});

const csv = (lines: string[]) => Buffer.from(lines.join('\n'), 'utf8');

const SHEET = csv([
  'Descrição;Código;NCM;CFOP;Preço;Estoque',
  'Camiseta;CAM-1;61091000;5102;49,90;3',
  'Boné;BON-1;65050090;5102;29,90;1',
  ';X;123;;abc;0',
  'boné;BON-2;65050090;5102;35,00;2',
]);

describe('ProductImportService', () => {
  function build(existing: ServiceFavorite[] = []) {
    const repo = {
      list: jest.fn().mockResolvedValue(existing),
      saveProducts: jest.fn().mockResolvedValue({ created: 1, updated: 1 }),
    } as unknown as jest.Mocked<IServiceFavoriteRepository>;
    return { repo, service: new ProductImportService(repo) };
  }

  const input = (
    bytes: Buffer,
    dryRun: boolean,
    fileName = 'produtos.csv',
  ) => ({
    companyId: 'c',
    tenantId: 't',
    fileName,
    bytes,
    dryRun,
  });

  it('previews without saving: new, updated, invalid and repeated rows', async () => {
    const { repo, service } = build([saved('Camiseta')]);
    const result = await service.import(input(SHEET, true));
    expect(repo.saveProducts).not.toHaveBeenCalled();
    expect(repo.list).toHaveBeenCalledWith('c', 't', 'product');
    expect(result).toMatchObject({
      dryRun: true,
      totals: { rows: 4, created: 1, updated: 1, invalid: 1, duplicate: 1 },
      existing: 1,
      limit: MAX_PRODUCTS_PER_COMPANY,
      overLimit: false,
      unknownColumns: ['Estoque'],
    });
    expect(result.rows.map((row) => [row.line, row.status])).toEqual([
      [2, 'updated'],
      [3, 'duplicate'],
      [4, 'invalid'],
      [5, 'created'],
    ]);
    expect(result.rows[2]).toMatchObject({
      description: null,
      errors: [
        { field: 'descricao', code: 'required' },
        { field: 'ncm', code: 'invalid' },
        { field: 'preco', code: 'invalid' },
      ],
    });
  });

  it('saves the valid rows, the last repeated description winning', async () => {
    const { repo, service } = build([saved('Camiseta')]);
    const result = await service.import(input(SHEET, false));
    expect(result.dryRun).toBe(false);
    const products = repo.saveProducts.mock.calls[0][2];
    expect(repo.saveProducts.mock.calls[0].slice(0, 2)).toEqual(['c', 't']);
    expect(products.map((p) => [p.description, p.code, p.unitPrice])).toEqual([
      ['Camiseta', 'CAM-1', 49.9],
      ['boné', 'BON-2', 35],
    ]);
  });

  it('refuses to save past the catalog limit, and the preview says so', async () => {
    const full = Array.from({ length: MAX_PRODUCTS_PER_COMPANY - 1 }, (_, i) =>
      saved(`Produto ${i}`),
    );
    const { repo, service } = build(full);
    await expect(service.import(input(SHEET, true))).resolves.toMatchObject({
      overLimit: true,
      totals: { created: 2 },
    });
    await expect(service.import(input(SHEET, false))).rejects.toMatchObject({
      response: { code: 'PRODUCT_FAVORITES_LIMIT' },
    });
    await expect(service.import(input(SHEET, false))).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(repo.saveProducts).not.toHaveBeenCalled();
  });

  it('saves nothing when no row is valid', async () => {
    const { repo, service } = build();
    const result = await service.import(
      input(csv(['descricao,ncm,preco', ',1,x']), false),
    );
    expect(result.totals.invalid).toBe(1);
    expect(repo.saveProducts).not.toHaveBeenCalled();
  });

  it('asks for the required columns', async () => {
    const { service } = build();
    await expect(
      service.import(input(csv(['Nome,Estoque', 'Camiseta,3']), true)),
    ).rejects.toMatchObject({
      response: {
        code: 'PRODUCT_IMPORT_COLUMNS_MISSING',
        details: { missing: ['ncm', 'preco'] },
      },
    });
  });

  it('turns whole-file problems into product errors', async () => {
    const { service } = build();
    await expect(
      service.import(input(csv(['descricao,ncm,preco']), true)),
    ).rejects.toMatchObject({ response: { code: 'PRODUCT_IMPORT_EMPTY' } });
    const many = csv([
      'descricao,ncm,preco',
      ...Array.from({ length: 1001 }, (_, i) => `P${i},61091000,1`),
    ]);
    await expect(service.import(input(many, true))).rejects.toMatchObject({
      response: { code: 'PRODUCT_IMPORT_TOO_MANY_ROWS' },
    });
    await expect(
      service.import(input(Buffer.from('not a zip'), true, 'p.xlsx')),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.import(input(SHEET, true, 'produtos.pdf')),
    ).rejects.toBeInstanceOf(ImportFileInvalidError);
    await expect(
      service.import(input(Buffer.alloc(10 * 1024 * 1024 + 1), true)),
    ).rejects.toBeInstanceOf(ImportFileTooLargeError);
  });
});
