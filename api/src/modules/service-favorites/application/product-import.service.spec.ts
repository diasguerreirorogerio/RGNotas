import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  ImportFileInvalidError,
  ImportFileTooLargeError,
} from '@/modules/import/domain/import-error';
import type {
  IServiceFavoriteRepository,
  ServiceFavorite,
} from '../domain/service-favorite';
import { purchaseXml } from '../testing/purchase-xml.fixture';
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
  stockQuantity: null,
  stockMin: null,
  costPrice: null,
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

  describe('purchase XML', () => {
    const xmlInput = (
      files: Array<{ name: string; bytes: Buffer }>,
      dryRun: boolean,
      markupPercent = 0,
    ) => ({
      companyId: 'c',
      tenantId: 't',
      companyTaxId: '45678901000123',
      files,
      markupPercent,
      dryRun,
    });
    const xml = (name = 'compra.xml', options = {}) => ({
      name,
      bytes: Buffer.from(purchaseXml(options)),
    });

    it('previews the items of the notes with the markup, file by file', async () => {
      const { repo, service } = build([saved('Camiseta algodão')]);
      const result = await service.importXml(
        xmlInput(
          [
            xml(),
            xml('outra.xml', { dest: '99888777000166' }),
            { name: 'ruim.xml', bytes: Buffer.from('x') },
          ],
          true,
          50,
        ),
      );
      expect(repo.saveProducts).not.toHaveBeenCalled();
      expect(
        result.files?.map((f) => [f.name, f.error, f.items, f.otherRecipient]),
      ).toEqual([
        ['compra.xml', null, 2, false],
        ['outra.xml', null, 2, true],
        ['ruim.xml', 'unreadable', 0, false],
      ]);
      expect(result.totals).toEqual({
        rows: 4,
        created: 1,
        updated: 1,
        invalid: 0,
        duplicate: 2,
      });
      expect(result.rows[2]).toMatchObject({
        source: { file: 'outra.xml', item: 1 },
        status: 'updated',
        unitPrice: 30,
      });
      expect(result.rows[3]).toMatchObject({
        cfop: '5405',
        unit: 'CX',
        unitPrice: 11,
      });
    });

    it('saves the products, with the substitution CSOSN suggested', async () => {
      const { repo, service } = build();
      await service.importXml(xmlInput([xml()], false));
      const products = repo.saveProducts.mock.calls[0][2];
      expect(
        products.map((p) => [
          p.description,
          p.code,
          p.gtin,
          p.unitPrice,
          p.cfop,
          p.csosn,
        ]),
      ).toEqual([
        ['Camiseta algodão', 'F-100', '7891234567895', 20, null, null],
        ['Refrigerante 2L', 'F-200', null, 7.3333, '5405', '500'],
      ]);
    });

    it('adds the quantity bought to the stock, summing the same product across notes', async () => {
      const { repo, service } = build();
      const preview = await service.importXml({
        ...xmlInput([xml(), xml('outra.xml')], true),
        addToStock: true,
      });
      expect(preview.rows.map((r) => r.stockAdd)).toEqual([10, 10, 10, 10]);
      await service.importXml({
        ...xmlInput([xml(), xml('outra.xml')], false),
        addToStock: true,
      });
      const products = repo.saveProducts.mock.calls[0][2];
      expect(
        products.map((p) => [p.description, p.stockAdd, p.stockNote]),
      ).toEqual([
        ['Camiseta algodão', 20, 'Compra: NF-e 123'],
        ['Refrigerante 2L', 20, 'Compra: NF-e 123'],
      ]);
      // Without the option, nothing goes to the stock.
      await service.importXml(xmlInput([xml()], false));
      expect(repo.saveProducts.mock.calls[1][2][0].stockAdd).toBeUndefined();
    });

    it('refuses files that are not XML, too many files, and notes without items', async () => {
      const { service } = build();
      await expect(
        service.importXml(
          xmlInput([{ name: 'a.pdf', bytes: Buffer.from('x') }], true),
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_XML_FILE_INVALID' },
      });
      await expect(
        service.importXml(
          xmlInput(
            Array.from({ length: 101 }, () => xml()),
            true,
          ),
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_XML_TOO_MANY_FILES' },
      });
      await expect(
        service.importXml(xmlInput([xml('nfce.xml', { model: '65' })], true)),
      ).rejects.toMatchObject({ response: { code: 'PRODUCT_XML_NO_ITEMS' } });
      await expect(
        service.importXml(xmlInput([], true)),
      ).rejects.toBeInstanceOf(ImportFileInvalidError);
    });
  });
});
