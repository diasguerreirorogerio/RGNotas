import { ConflictException } from '@nestjs/common';
import { PlatformPaymentRefundService } from './platform-payment-refund.service';

const TENANT = '11111111-1111-4111-8111-111111111111';
const PAY = '22222222-2222-4222-8222-222222222222';
const actor = {
  authUserId: 'admin-1',
  email: 'dono@plataforma.test',
  ipHash: 'h',
} as never;

function setup(opts: { tenant?: boolean; fail?: Error } = {}) {
  const tenants = {
    findById: jest.fn(async () =>
      opts.tenant === false ? null : { id: TENANT },
    ),
  };
  const refunds = {
    refund: jest.fn(async () => {
      if (opts.fail) throw opts.fail;
      return {
        paymentId: PAY,
        provider: 'efi' as const,
        amountCents: 990,
        refund: 'processing' as const,
        unitsRevoked: 10,
        unitsUnrecovered: 0,
        planEnded: false,
        contractCancelled: null,
      };
    }),
  };
  const audit = { insert: jest.fn().mockResolvedValue(undefined) };
  const service = new PlatformPaymentRefundService(
    tenants as never,
    refunds as never,
    audit as never,
  );
  return { service, refunds, audit };
}

describe('PlatformPaymentRefundService', () => {
  it('refunds and audits who did it, why and what happened', async () => {
    const f = setup();
    const result = await f.service.refund(actor, TENANT, PAY, {
      reason: 'Cliente pediu o cancelamento',
      endPlan: true,
    });
    expect(f.refunds.refund).toHaveBeenCalledWith(TENANT, PAY, {
      endPlan: true,
    });
    expect(result.refund).toBe('processing');
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment_refunded',
        actorEmail: 'dono@plataforma.test',
        targetTenantId: TENANT,
        reason: 'Cliente pediu o cancelamento',
        success: true,
        payload: expect.objectContaining({
          paymentId: PAY,
          provider: 'efi',
          unitsRevoked: 10,
        }),
      }),
    );
  });

  it('audits a refused refund with its error code and lets the error through', async () => {
    const f = setup({
      fail: new ConflictException({ code: 'PAYMENT_NOT_REFUNDABLE' }),
    });
    await expect(
      f.service.refund(actor, TENANT, PAY, {
        reason: 'Motivo',
        endPlan: false,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        payload: expect.objectContaining({ error: 'PAYMENT_NOT_REFUNDABLE' }),
      }),
    );
  });

  it('answers not found for an unknown account', async () => {
    const f = setup({ tenant: false });
    await expect(
      f.service.refund(actor, TENANT, PAY, {
        reason: 'Motivo',
        endPlan: false,
      }),
    ).rejects.toMatchObject({ response: { code: 'RESOURCE_NOT_FOUND' } });
    expect(f.refunds.refund).not.toHaveBeenCalled();
  });
});
