import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { RevenueReport } from '../domain/revenue-report';
import { RevenueReportService } from './revenue-report.service';

const MONEY = '"R$" #,##0.00';
const TYPE_LABEL = { nfse: 'NFS-e', nfe: 'NF-e', nfce: 'NFC-e' } as const;
const reais = (cents: number) => Math.round(cents) / 100;

export interface RevenueWorkbook {
  filename: string;
  content: Buffer;
  /** Notes in the month: no workbook is made for an empty month. */
  count: number;
}

/** The last day (YYYY-MM-DD) of a YYYY-MM month. */
function lastDay(month: string): string {
  const [year, mm] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, mm, 0)).toISOString().slice(0, 10);
}

/**
 * The month's revenue as an Excel file for the accountant (pt-BR): summary with the taxes on the
 * notes, by customer and by service/product. Only live, authorized notes of one company. The file
 * carries no product name: the author is the company itself.
 */
@Injectable()
export class RevenueWorkbookService {
  constructor(private readonly reports: RevenueReportService) {}

  async monthly(input: {
    tenantId: string;
    companyId: string;
    companyName: string;
    companyTaxId: string;
    /** YYYY-MM. */
    month: string;
  }): Promise<RevenueWorkbook | null> {
    const report = await this.reports.revenue(input.tenantId, 'live', {
      from: `${input.month}-01`,
      to: lastDay(input.month),
      companyId: input.companyId,
      type: 'all',
    });
    if (report.totals.count === 0) return null;
    const content = await this.build(report, input);
    return {
      filename: `faturamento-${input.month}-${input.companyTaxId}.xlsx`,
      content,
      count: report.totals.count,
    };
  }

  async build(
    report: RevenueReport,
    company: { companyName: string; companyTaxId: string; month: string },
  ): Promise<Buffer> {
    const book = new ExcelJS.Workbook();
    book.creator = company.companyName;
    book.lastModifiedBy = company.companyName;
    // A fixed date keeps the same month the same file.
    book.created = new Date(`${report.to}T12:00:00Z`);
    book.modified = book.created;

    const summary = book.addWorksheet('Resumo');
    summary.columns = [{ width: 44 }, { width: 18 }, { width: 12 }];
    const title = (text: string) => {
      const row = summary.addRow([text]);
      row.font = { bold: true };
    };
    const money = (label: string, cents: number, count?: number) => {
      const row = summary.addRow([label, reais(cents), count ?? null]);
      row.getCell(2).numFmt = MONEY;
    };
    summary.addRow(['Empresa', company.companyName]);
    summary.addRow(['CPF/CNPJ', company.companyTaxId]);
    summary.addRow(['Mês', company.month]);
    summary.addRow([
      'Critério',
      'Notas autorizadas do ambiente real, pela data de emissão (horário de Brasília); canceladas ficam de fora.',
    ]);
    summary.addRow([]);
    title('Faturamento');
    summary.addRow(['', 'Valor', 'Notas']).font = { italic: true };
    for (const type of ['nfse', 'nfe', 'nfce'] as const) {
      const amount = report.totals.byType[type];
      if (amount.count > 0)
        money(TYPE_LABEL[type], amount.amountCents, amount.count);
    }
    money('Total', report.totals.amountCents, report.totals.count);
    summary.lastRow!.font = { bold: true };
    summary.addRow([]);
    title('Impostos destacados nas notas');
    const { nfse, products } = report.taxes;
    money('ISS das NFS-e', nfse.issCents);
    money('ISS retido pelos tomadores', nfse.issWithheldCents);
    money(
      'Retenções federais (IRRF, PIS, COFINS, CSLL, INSS)',
      nfse.federalWithheldCents,
    );
    money(
      'Valor aproximado dos tributos (NF-e/NFC-e, Lei 12.741/2012)',
      products.approximateTaxesCents,
    );
    money(
      'Crédito de ICMS do Simples (CSOSN 101)',
      products.simplesCreditCents,
    );
    if (nfse.notesWithoutCalculation > 0)
      summary.addRow([
        `${nfse.notesWithoutCalculation} NFS-e sem cálculo guardado ficaram fora dos impostos acima.`,
      ]);

    const customers = book.addWorksheet('Por cliente');
    customers.columns = [
      { header: 'Cliente', width: 40 },
      { header: 'CPF/CNPJ', width: 20 },
      { header: 'Notas', width: 10 },
      { header: 'Valor', width: 18, style: { numFmt: MONEY } },
    ];
    customers.getRow(1).font = { bold: true };
    for (const c of report.byCustomer)
      customers.addRow([
        c.name ?? (c.taxId ? '' : 'Consumidor não identificado'),
        c.taxId ?? '',
        c.count,
        reais(c.amountCents),
      ]);

    const items = book.addWorksheet('Por serviço-produto');
    items.columns = [
      { header: 'Tipo', width: 12 },
      { header: 'Código', width: 16 },
      { header: 'Descrição', width: 44 },
      { header: 'Quantidade', width: 12 },
      { header: 'Notas', width: 10 },
      { header: 'Valor', width: 18, style: { numFmt: MONEY } },
    ];
    items.getRow(1).font = { bold: true };
    for (const i of report.byItem)
      items.addRow([
        i.kind === 'service' ? 'Serviço' : 'Produto',
        i.code ?? '',
        i.description ?? '',
        i.quantity,
        i.count,
        reais(i.amountCents),
      ]);
    if (report.truncated)
      summary.addRow([
        'Há mais de 1.000 clientes ou itens no mês: as abas trazem os 1.000 de maior valor.',
      ]);

    return Buffer.from(await book.xlsx.writeBuffer());
  }
}
