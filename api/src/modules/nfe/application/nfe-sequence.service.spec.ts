import { UnprocessableEntityException } from '@nestjs/common';
import { NfeSequenceService } from './nfe-sequence.service';

const company = { id: 'c1', taxId: '11222333000181' };

function build(opts: {
  rows?: Array<{ model: 55 | 65; series: number; lastNumber: number }>;
  setNext?: () => unknown;
}) {
  const companies = { findById: jest.fn().mockResolvedValue(company) };
  const settings = {
    get: jest
      .fn()
      .mockResolvedValue({ defaultSeries: 1, nfceDefaultSeries: 2 }),
  };
  const numbering = {
    listForCompany: jest.fn().mockResolvedValue(opts.rows ?? []),
    setNext: jest
      .fn()
      .mockImplementation(
        opts.setNext ??
          (() => Promise.resolve({ applied: true, previousLast: 0 })),
      ),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new NfeSequenceService(
    companies as never,
    settings as never,
    numbering as never,
    audit,
  );
  return { service, companies, numbering, audit };
}

describe('NfeSequenceService', () => {
  it('lists the default series of each model and every series with a counter', async () => {
    const { service, companies } = build({
      rows: [
        { model: 55, series: 1, lastNumber: 120 },
        { model: 55, series: 5, lastNumber: 3 },
      ],
    });
    expect(await service.list('c1', 't1', 'test')).toEqual([
      {
        model: 55,
        type: 'nfe',
        series: 1,
        lastNumber: 120,
        nextNumber: 121,
        isDefault: true,
      },
      {
        model: 55,
        type: 'nfe',
        series: 5,
        lastNumber: 3,
        nextNumber: 4,
        isDefault: false,
      },
      {
        model: 65,
        type: 'nfce',
        series: 2,
        lastNumber: 0,
        nextNumber: 1,
        isDefault: true,
      },
    ]);
    expect(companies.findById).toHaveBeenCalledWith('c1', 't1', 'test');
  });

  it('refuses a number already used and says the minimum', async () => {
    const { service, audit } = build({
      setNext: () => Promise.resolve({ applied: false, currentLast: 120 }),
    });
    const attempt = service.setNext('c1', 't1', 'live', {
      model: 55,
      series: 1,
      nextNumber: 100,
    });
    await expect(attempt).rejects.toBeInstanceOf(UnprocessableEntityException);
    await expect(attempt).rejects.toMatchObject({
      response: {
        code: 'NFE_NUMBER_BELOW_CURRENT',
        details: [expect.objectContaining({ minimum: 121 })],
      },
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('moves forward and records who changed it, from and to', async () => {
    const { service, numbering, audit } = build({
      rows: [{ model: 65, series: 2, lastNumber: 1200 }],
      setNext: () => Promise.resolve({ applied: true, previousLast: 40 }),
    });
    const view = await service.setNext('c1', 't1', 'live', {
      model: 65,
      series: 2,
      nextNumber: 1201,
    });
    expect(numbering.setNext).toHaveBeenCalledWith(
      {
        tenantId: 't1',
        companyId: 'c1',
        environment: 'live',
        model: 65,
        series: 2,
      },
      1201,
    );
    expect(view).toMatchObject({
      model: 65,
      type: 'nfce',
      series: 2,
      nextNumber: 1201,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 't1',
        environment: 'live',
        action: 'company.updated',
        target: expect.objectContaining({ type: 'company', id: 'c1' }),
        metadata: {
          fields: 'nfeNextNumber',
          model: 65,
          series: 2,
          fromNextNumber: 41,
          toNextNumber: 1201,
        },
      }),
    );
  });

  it('does not record anything when the number was already the next one', async () => {
    const { service, audit } = build({
      setNext: () => Promise.resolve({ applied: true, previousLast: 9 }),
    });
    await service.setNext('c1', 't1', 'test', {
      model: 55,
      series: 1,
      nextNumber: 10,
    });
    expect(audit.record).not.toHaveBeenCalled();
  });
});
