import { ConflictException } from '@nestjs/common';
import type { NonpaymentRow } from '../infra/read/platform-nonpayment.read-repository';
import { PlatformNonpaymentService } from './platform-nonpayment.service';

const NOW = new Date('2026-03-23T12:00:00Z');
const ACTOR = {
  authUserId: 'admin-1',
  email: 'admin@example.com',
  ipHash: 'hash',
} as never;
const TENANT = '11111111-1111-4111-8111-111111111111';
const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

function row(over: Partial<NonpaymentRow> = {}): NonpaymentRow {
  return {
    tenantId: TENANT,
    userId: 'u1',
    email: 'dono@example.com',
    plan: 'pro',
    planName: 'Pro',
    paidUntil: new Date('2026-03-01T15:00:00Z'),
    holdUntil: null,
    suspendedAt: null,
    suspendedForNonpayment: false,
    ...over,
  };
}

function setup(rows: NonpaymentRow[] = [], suspendDays = 15) {
  const read = { list: jest.fn(async () => ({ rows, truncated: false })) };
  const settings = {
    renewalNoticeConfig: () => ({
      enabled: true,
      days: [7],
      graceDays: 7,
      suspendDays,
    }),
  };
  const invoices = {
    context: jest.fn(async () => ({ amountCents: 4990 })),
  };
  const nonpayment = {
    hold: jest.fn(async () => ({ holdUntil: '2026-04-02', reactivated: true })),
    resend: jest.fn(async (): Promise<string> => 'sent'),
  };
  const tenants = { findById: jest.fn(async () => ({ id: TENANT })) };
  const audit = { insert: jest.fn(async () => undefined) };
  const service = new PlatformNonpaymentService(
    read as never,
    settings as never,
    invoices as never,
    nonpayment as never,
    tenants as never,
    audit as never,
  );
  return { service, invoices, nonpayment, tenants, audit };
}

describe('PlatformNonpaymentService', () => {
  it('tells where each unpaid plan stands and when the suspension comes', async () => {
    const { service } = setup([
      row({ tenantId: ID(0), paidUntil: new Date('2026-03-20T15:00:00Z') }),
      row({ tenantId: ID(1), paidUntil: new Date('2026-03-10T15:00:00Z') }),
      row({ tenantId: ID(2), paidUntil: new Date('2026-03-03T15:00:00Z') }),
      row({ tenantId: ID(3), holdUntil: '2026-04-02' }),
      row({
        tenantId: ID(4),
        suspendedForNonpayment: true,
        suspendedAt: new Date('2026-03-23T11:50:00Z'),
      }),
      row({ tenantId: ID(5), paidUntil: new Date('2026-01-01T15:00:00Z') }),
    ]);
    const result = await service.list(NOW);
    const by = Object.fromEntries(result.accounts.map((a) => [a.tenantId, a]));
    expect(by[ID(0)]).toMatchObject({
      stage: 'grace',
      daysLate: 3,
      suspendDate: '2026-04-11',
    });
    expect(by[ID(1)]).toMatchObject({
      stage: 'paused',
      suspendDate: '2026-04-01',
    });
    expect(by[ID(2)]).toMatchObject({
      stage: 'warning',
      suspendDate: '2026-03-25',
    });
    expect(by[ID(3)]).toMatchObject({
      stage: 'on_hold',
      suspendDate: '2026-04-02',
      holdUntil: '2026-04-02',
    });
    expect(by[ID(4)]).toMatchObject({
      stage: 'suspended',
      suspendedAt: '2026-03-23T11:50:00.000Z',
      daysLate: 22,
    });
    expect(by[ID(5)]).toMatchObject({ stage: 'overdue', suspendDate: null });
    expect(result.totalAmountCents).toBe(6 * 4990);
    expect(result).toMatchObject({ graceDays: 7, suspendDays: 15 });
  });

  it('shows no suspension date when the automatic suspension is off', async () => {
    const { service } = setup([row()], 0);
    const [account] = (await service.list(NOW)).accounts;
    expect(account).toMatchObject({ stage: 'overdue', suspendDate: null });
  });

  it('shows no amount when the bill cannot be loaded', async () => {
    const { service, invoices } = setup([row()]);
    invoices.context.mockRejectedValueOnce(new Error('boom'));
    const [account] = (await service.list(NOW)).accounts;
    expect(account?.amountCents).toBeNull();
  });

  it('gives more days and keeps the reason in the audit trail', async () => {
    const { service, nonpayment, audit } = setup();
    await expect(
      service.hold(ACTOR, TENANT, { days: 10, reason: 'Combinado' }),
    ).resolves.toEqual({
      tenantId: TENANT,
      holdUntil: '2026-04-02',
      reactivated: true,
    });
    expect(nonpayment.hold).toHaveBeenCalledWith(TENANT, 10);
    expect(audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'nonpayment_hold',
        targetTenantId: TENANT,
        reason: 'Combinado',
        success: true,
        payload: { days: 10, holdUntil: '2026-04-02', reactivated: true },
      }),
    );
  });

  it('records a refused resend with its code', async () => {
    const { service, nonpayment, audit } = setup();
    nonpayment.resend.mockResolvedValueOnce('recently-sent');
    const error: unknown = await service
      .resend(ACTOR, TENANT, { reason: 'Cliente pediu' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'NONPAYMENT_RECENTLY_SENT',
    });
    expect(audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'nonpayment_resend',
        success: false,
        payload: { error: 'NONPAYMENT_RECENTLY_SENT' },
      }),
    );
  });

  it('answers 404 for an account that does not exist', async () => {
    const { service, tenants, nonpayment } = setup();
    tenants.findById.mockResolvedValueOnce(null as never);
    await expect(
      service.hold(ACTOR, TENANT, { days: 5, reason: 'Motivo' }),
    ).rejects.toMatchObject({ status: 404 });
    expect(nonpayment.hold).not.toHaveBeenCalled();
  });
});
