import ExcelJS from 'exceljs';
import type { RevenueReport } from '../domain/revenue-report';
import { RevenueWorkbookService } from './revenue-workbook.service';

const amount = (count: number, amountCents: number) => ({
  count,
  amountCents,
});

function report(over: Partial<RevenueReport> = {}): RevenueReport {
  const byType = {
    nfse: amount(2, 150000),
    nfe: amount(1, 50050),
    nfce: amount(0, 0),
  };
  return {
    from: '2026-10-01',
    to: '2026-10-31',
    timezone: 'America/Sao_Paulo',
    companyId: 'company-1',
    type: 'all',
    totals: { ...amount(3, 200050), byType },
    byMonth: [],
    byCustomer: [
      { taxId: '11222333000181', name: 'Cliente A', ...amount(2, 150000) },
      { taxId: null, name: null, ...amount(1, 50050) },
    ],
    byItem: [
      {
        kind: 'service',
        code: '01.07',
        description: 'Suporte',
        quantity: 2,
        ...amount(2, 150000),
      },
    ],
    truncated: false,
    previous: {
      from: '2026-09-01',
      to: '2026-09-30',
      totals: {
        ...amount(0, 0),
        byType: { nfse: amount(0, 0), nfe: amount(0, 0), nfce: amount(0, 0) },
      },
    },
    taxes: {
      nfse: {
        issCents: 7500,
        issWithheldCents: 0,
        federalWithheldCents: 1650,
        notesWithoutCalculation: 0,
      },
      products: { approximateTaxesCents: 9000, simplesCreditCents: 1250 },
    },
    simples: { available: false, reason: 'not_simples' },
    ...over,
  };
}

const company = {
  tenantId: 'tenant-1',
  companyId: 'company-1',
  companyName: 'Acme Ltda',
  companyTaxId: '11222333000181',
};

async function read(content: Buffer) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(content as unknown as ArrayBuffer);
  return book;
}

describe('RevenueWorkbookService', () => {
  it('asks the live report for the whole month of the company', async () => {
    const reports = { revenue: jest.fn().mockResolvedValue(report()) };
    const service = new RevenueWorkbookService(reports as never);
    const file = await service.monthly({ ...company, month: '2026-02' });
    expect(reports.revenue).toHaveBeenCalledWith('tenant-1', 'live', {
      from: '2026-02-01',
      to: '2026-02-28',
      companyId: 'company-1',
      type: 'all',
    });
    expect(file?.filename).toBe('faturamento-2026-02-11222333000181.xlsx');
    expect(file?.count).toBe(3);
  });

  it('makes no file for a month without notes', async () => {
    const empty = report({
      totals: {
        ...amount(0, 0),
        byType: { nfse: amount(0, 0), nfe: amount(0, 0), nfce: amount(0, 0) },
      },
    });
    const reports = { revenue: jest.fn().mockResolvedValue(empty) };
    const service = new RevenueWorkbookService(reports as never);
    await expect(
      service.monthly({ ...company, month: '2026-10' }),
    ).resolves.toBeNull();
  });

  it('writes the summary, customers and items, authored by the company', async () => {
    const service = new RevenueWorkbookService({} as never);
    const book = await read(
      await service.build(report(), { ...company, month: '2026-10' }),
    );
    expect(book.creator).toBe('Acme Ltda');
    expect(book.worksheets.map((sheet) => sheet.name)).toEqual([
      'Resumo',
      'Por cliente',
      'Por serviço-produto',
    ]);

    const rows: unknown[][] = [];
    book.getWorksheet('Resumo')!.eachRow((row) => {
      rows.push((row.values as unknown[]).slice(1));
    });
    expect(rows).toContainEqual(['Empresa', 'Acme Ltda']);
    expect(rows).toContainEqual(['NFS-e', 1500, 2]);
    expect(rows).toContainEqual(['NF-e', 500.5, 1]);
    expect(rows).toContainEqual(['Total', 2000.5, 3]);
    expect(rows).toContainEqual(['ISS das NFS-e', 75]);
    expect(rows.some((row) => row[0] === 'NFC-e')).toBe(false);

    const customers = book.getWorksheet('Por cliente')!;
    expect(customers.getRow(2).values).toEqual([
      undefined,
      'Cliente A',
      '11222333000181',
      2,
      1500,
    ]);
    expect(customers.getRow(3).getCell(1).value).toBe(
      'Consumidor não identificado',
    );
    expect(customers.getRow(2).getCell(4).numFmt).toBe('"R$" #,##0.00');

    const items = book.getWorksheet('Por serviço-produto')!;
    expect(items.getRow(2).getCell(1).value).toBe('Serviço');
    expect(items.getRow(2).getCell(3).value).toBe('Suporte');

    const text = JSON.stringify(rows).toLowerCase();
    expect(text).not.toContain('rg notas');
    expect(text).not.toContain('rgnotas');
  });
});
