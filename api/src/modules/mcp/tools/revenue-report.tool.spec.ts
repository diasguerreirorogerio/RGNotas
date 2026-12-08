import 'reflect-metadata';
import {
  createRevenueReportHandler,
  periodRange,
  REVENUE_REPORT_TOOL,
} from './revenue-report.tool';

const ctx = {
  activeTenantId: 'tenant-1',
  tenantId: 'tenant-1',
  executionEnvironment: 'test',
} as never;
const COMPANY_ID = '5d0c8a52-2f4b-4c1b-8d0d-0d6c1a9e1b02';
// 2026-12-01 01:30 UTC is still 30 November in São Paulo.
const now = new Date('2026-12-01T01:30:00Z');

const row = (n: number) => ({
  taxId: String(n),
  name: `C${n}`,
  count: 1,
  amountCents: 100 * n,
});

describe('revenue_report tool', () => {
  const findById = jest.fn();
  const findByTaxId = jest.fn();
  const revenue = jest.fn();
  const companies = { findById, findByTaxId };
  const handler = () =>
    createRevenueReportHandler(companies, { revenue }, () => now);

  beforeEach(() => {
    jest.resetAllMocks();
    findById.mockResolvedValue({ id: COMPANY_ID });
    findByTaxId.mockResolvedValue({ id: COMPANY_ID });
    revenue.mockResolvedValue({
      from: '2026-11-01',
      to: '2026-11-30',
      byCustomer: Array.from({ length: 30 }, (_, i) => row(i)),
      byItem: [],
      truncated: false,
    });
  });

  it('names the periods by the São Paulo calendar', () => {
    expect(periodRange('this_month', now)).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(periodRange('last_month', now)).toEqual({
      from: '2026-10-01',
      to: '2026-10-31',
    });
    expect(periodRange('last_12_months', now)).toEqual({
      from: '2025-12-01',
      to: '2026-11-30',
    });
    expect(periodRange('this_year', now)).toEqual({
      from: '2026-01-01',
      to: '2026-11-30',
    });
    expect(periodRange('last_year', now)).toEqual({
      from: '2025-01-01',
      to: '2025-12-31',
    });
  });

  it('defaults to this month, every company and type, in the connection environment', async () => {
    const result = await handler()({}, ctx);
    expect(revenue).toHaveBeenCalledWith('tenant-1', 'test', {
      from: '2026-11-01',
      to: '2026-11-30',
      companyId: null,
      type: 'all',
      serviceAnnex: undefined,
      productAnnex: undefined,
    });
    expect(result.byCustomer).toHaveLength(20);
    expect(result.truncated).toBe(true);
  });

  it('takes explicit dates, a company by CNPJ, the annexes and the rows', async () => {
    const result = await handler()(
      {
        from: '2026-01-01',
        to: '2026-06-30',
        period: 'last_year',
        tax_id: '11.222.333/0001-81',
        type: 'nfse',
        service_annex: 'V',
        product_annex: 'II',
        rows: 50,
      },
      ctx,
    );
    expect(findByTaxId).toHaveBeenCalledWith(
      '11.222.333/0001-81',
      'tenant-1',
      'test',
    );
    expect(revenue).toHaveBeenCalledWith('tenant-1', 'test', {
      from: '2026-01-01',
      to: '2026-06-30',
      companyId: COMPANY_ID,
      type: 'nfse',
      serviceAnnex: 'V',
      productAnnex: 'II',
    });
    expect(result.byCustomer).toHaveLength(30);
    expect(result.truncated).toBe(false);
  });

  it('checks a company id belongs to the workspace', async () => {
    findById.mockRejectedValue(new Error('Company not found'));
    await expect(handler()({ company_id: COMPANY_ID }, ctx)).rejects.toThrow(
      'Company not found',
    );
    expect(revenue).not.toHaveBeenCalled();
  });

  it('refuses half a range, a bad date or a bad annex', async () => {
    await expect(handler()({ from: '2026-01-01' }, ctx)).rejects.toThrow(
      /Invalid input: to/,
    );
    await expect(
      handler()({ from: '01/01/2026', to: '2026-01-31' }, ctx),
    ).rejects.toThrow(/from must be YYYY-MM-DD/);
    await expect(handler()({ service_annex: 'I' }, ctx)).rejects.toThrow(
      /service_annex/,
    );
    await expect(handler()({ rows: 500 }, ctx)).rejects.toThrow(/rows/);
    expect(revenue).not.toHaveBeenCalled();
  });

  it('is described for agents', () => {
    expect(REVENUE_REPORT_TOOL.name).toBe('revenue_report');
    expect(REVENUE_REPORT_TOOL.description).toContain('cents');
  });
});
