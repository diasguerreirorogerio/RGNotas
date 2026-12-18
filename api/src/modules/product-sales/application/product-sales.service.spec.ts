import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { CompanyService } from '@/modules/company/application/company.service';
import { ProductSalesService } from './product-sales.service';

describe('ProductSalesService', () => {
  const rows = jest.fn();
  const catalog = jest.fn();
  const findById = jest.fn();
  const service = new ProductSalesService(
    { findById } as unknown as CompanyService,
    { rows, catalog },
  );

  beforeEach(() => {
    jest.resetAllMocks();
    findById.mockResolvedValue({ id: 'c1' });
    rows.mockResolvedValue([]);
    catalog.mockResolvedValue([]);
  });

  it('checks the company and reads the period of the account and environment', async () => {
    const report = await service.report(
      'c1',
      't1',
      'live',
      '2026-12-01',
      '2026-12-15',
    );
    expect(findById).toHaveBeenCalledWith('c1', 't1', 'live');
    const scope = {
      from: '2026-12-01',
      to: '2026-12-15',
      tenantId: 't1',
      environment: 'live',
      companyId: 'c1',
    };
    expect(rows).toHaveBeenCalledWith(scope);
    expect(catalog).toHaveBeenCalledWith(scope);
    expect(report).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-15',
      products: [],
      idle: [],
    });
  });

  it('answers PRODUCT_SALES_PERIOD_INVALID before reading anything', async () => {
    await expect(
      service.report('c1', 't1', 'test', '2026-12-10', '2026-12-01'),
    ).rejects.toMatchObject({
      constructor: UnprocessableEntityException,
      response: { code: 'PRODUCT_SALES_PERIOD_INVALID' },
    });
    expect(findById).not.toHaveBeenCalled();
    expect(rows).not.toHaveBeenCalled();
  });

  it('lets the company check fail as it does elsewhere', async () => {
    findById.mockRejectedValue(
      new NotFoundException({ code: 'COMPANY_NOT_FOUND' }),
    );
    await expect(
      service.report('c1', 't1', 'test', undefined, undefined),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(rows).not.toHaveBeenCalled();
  });
});
