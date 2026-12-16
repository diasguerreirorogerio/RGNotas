import { ConflictException, NotFoundException } from '@nestjs/common';
import { PlatformEmailsService } from './platform-emails.service';

const TENANT = '11111111-1111-4111-8111-111111111111';
const PAY = '22222222-2222-4222-8222-222222222222';
const actor = {
  authUserId: 'admin-1',
  email: 'dono@plataforma.test',
  ipHash: 'h',
} as never;

function setup(
  opts: {
    tenant?: boolean;
    receipt?: { result: string; reason?: string; to?: string[] };
  } = {},
) {
  const log = {
    list: jest.fn(async () => [
      {
        emailId: 'notice_1',
        kind: 'notice',
        recipient: 'maria@cliente.test',
        subject: 'Recibo',
        status: 'failed',
        attempts: 3,
        error: 'SMTP 550',
        createdAt: new Date('2026-12-15T12:00:00Z'),
        updatedAt: new Date('2026-12-15T12:05:00Z'),
      },
    ]),
  };
  const tenants = {
    findById: jest.fn(async () =>
      opts.tenant === false ? null : { id: TENANT },
    ),
  };
  const receipts = {
    receipt: jest.fn(
      async () =>
        opts.receipt ?? { result: 'sent', to: ['maria@cliente.test'] },
    ),
  };
  const audit = { insert: jest.fn().mockResolvedValue(undefined) };
  const service = new PlatformEmailsService(
    log as never,
    tenants as never,
    receipts as never,
    audit as never,
  );
  return { service, log, receipts, audit };
}

describe('PlatformEmailsService', () => {
  it('lists the e-mail log with dates as text', async () => {
    const f = setup();
    const rows = await f.service.emails({ q: 'maria', status: 'failed' });
    expect(f.log.list).toHaveBeenCalledWith({ q: 'maria', status: 'failed' });
    expect(rows[0]).toMatchObject({
      recipient: 'maria@cliente.test',
      status: 'failed',
      error: 'SMTP 550',
      createdAt: '2026-12-15T12:00:00.000Z',
    });
  });

  it('resends the receipt forced, with the reason in the audit', async () => {
    const f = setup();
    await expect(
      f.service.resendReceipt(actor, TENANT, PAY, 'Cliente não recebeu'),
    ).resolves.toEqual({ paymentId: PAY, sentTo: ['maria@cliente.test'] });
    expect(f.receipts.receipt).toHaveBeenCalledWith(TENANT, PAY, {
      force: true,
    });
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'receipt_resend',
        targetTenantId: TENANT,
        reason: 'Cliente não recebeu',
        success: true,
        payload: { paymentId: PAY, sentTo: ['maria@cliente.test'] },
      }),
    );
  });

  it('explains a refusal and audits it as failed', async () => {
    const card = setup({ receipt: { result: 'skipped', reason: 'card' } });
    const error = await card.service
      .resendReceipt(actor, TENANT, PAY, 'Cliente pediu')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'RECEIPT_NOT_AVAILABLE',
    });
    expect(card.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        payload: { paymentId: PAY, error: 'RECEIPT_NOT_AVAILABLE' },
      }),
    );

    const nobody = setup({
      receipt: { result: 'skipped', reason: 'no-recipient' },
    });
    await expect(
      nobody.service.resendReceipt(actor, TENANT, PAY, 'Cliente pediu'),
    ).rejects.toMatchObject({
      response: { code: 'RECEIPT_NO_RECIPIENT' },
    });
    const missing = setup({
      receipt: { result: 'skipped', reason: 'not-found' },
    });
    await expect(
      missing.service.resendReceipt(actor, TENANT, PAY, 'Cliente pediu'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
