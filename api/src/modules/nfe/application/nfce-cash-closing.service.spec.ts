import { DateTime } from 'luxon';
import { NfceCashClosingService } from './nfce-cash-closing.service';

function build(notes: unknown[] = []) {
  const findById = jest.fn().mockResolvedValue({});
  const query = { notes: jest.fn().mockResolvedValue(notes) };
  const service = new NfceCashClosingService(
    { findById } as never,
    query as never,
  );
  return { service, findById, query };
}

const code = (c: string): unknown =>
  expect.objectContaining({ response: expect.objectContaining({ code: c }) });

describe('NfceCashClosingService', () => {
  it('checks the company and summarizes the day asked', async () => {
    const { service, findById, query } = build([
      {
        status: 'authorized',
        total: '9.90',
        number: 3,
        payment: { payments: [{ tPag: '17', amount: '9.90' }], change: '0' },
      },
    ]);
    const out = await service.close('c1', 't1', 'test', '2026-11-09');
    expect(findById).toHaveBeenCalledWith('c1', 't1', 'test');
    expect(query.notes).toHaveBeenCalledWith({
      tenantId: 't1',
      companyId: 'c1',
      environment: 'test',
      date: '2026-11-09',
    });
    expect(out).toMatchObject({
      companyId: 'c1',
      date: '2026-11-09',
      sold: { count: 1, total: '9.90' },
    });
  });

  it('takes today in São Paulo when no day is given', async () => {
    const { service, query } = build();
    const out = await service.close('c1', 't1', 'test', undefined);
    const today = DateTime.now().setZone('America/Sao_Paulo').toISODate();
    expect(out.date).toBe(today);
    expect(query.notes).toHaveBeenCalledWith(
      expect.objectContaining({ date: today }),
    );
  });

  it('refuses a malformed or future day before reading anything', async () => {
    const tomorrow = DateTime.now()
      .setZone('America/Sao_Paulo')
      .plus({ days: 1 })
      .toISODate()!;
    for (const date of ['2026-13-01', '10/12/2026', tomorrow]) {
      const { service, query } = build();
      await expect(service.close('c1', 't1', 'test', date)).rejects.toEqual(
        code('NFCE_CASH_DATE_INVALID'),
      );
      expect(query.notes).not.toHaveBeenCalled();
    }
  });

  it('refuses a day with more notes than a register makes', async () => {
    const { service } = build(new Array(20_001).fill({ status: 'rejected' }));
    await expect(
      service.close('c1', 't1', 'test', '2026-11-09'),
    ).rejects.toEqual(code('NFCE_CASH_DAY_TOO_LARGE'));
  });
});
