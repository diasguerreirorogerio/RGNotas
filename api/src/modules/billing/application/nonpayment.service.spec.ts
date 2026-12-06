import { NonpaymentService } from './nonpayment.service';

const NOW = new Date('2026-03-23T12:00:00Z');
const PAID_UNTIL = new Date('2026-03-01T15:00:00Z');

function setup(
  overrides: {
    suspendDays?: number;
    kind?: 'admin' | 'nonpayment' | null;
    context?: object | null;
    billing?: object | null;
    plan?: string;
    recipients?: string[];
  } = {},
) {
  const billingRow = {
    stripeStatus: 'active',
    paidUntil: PAID_UNTIL,
    cancelAtPeriodEnd: false,
    complimentarySince: null,
    complimentaryUntil: null,
    ...overrides.billing,
  };
  const billing = {
    current: jest.fn(async () => ({
      plan: { slug: overrides.plan ?? 'pro' },
      billing: overrides.billing === null ? null : billingRow,
    })),
  };
  const context =
    overrides.context === null
      ? null
      : {
          planName: 'Pro',
          paidUntil: PAID_UNTIL,
          amountCents: 4990,
          recipients: overrides.recipients ?? ['dono@example.com'],
          ...overrides.context,
        };
  const invoices = {
    context: jest.fn(async () => context),
    billingUrl: () => 'https://app.example/app/billing',
  };
  const settings = {
    renewalNoticeConfig: () => ({
      enabled: true,
      days: [7, 1],
      graceDays: 7,
      suspendDays: overrides.suspendDays ?? 15,
    }),
  };
  let kind = overrides.kind ?? null;
  const suspensions = {
    isSuspended: () => kind !== null,
    kindOf: () => kind,
    suspendForNonpayment: jest.fn(async () => {
      if (kind) return false;
      kind = 'nonpayment';
      return true;
    }),
    reactivateAfterPayment: jest.fn(async () => {
      if (kind !== 'nonpayment') return false;
      kind = null;
      return true;
    }),
  };
  const email = { enqueueNotice: jest.fn(async () => undefined) };
  const claimed = new Set<string>();
  const ledger = {
    claim: jest.fn(async (_t: string, k: string, period: string) => {
      const key = `${k}:${period}`;
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    }),
    release: jest.fn(async (_t: string, k: string, period: string) => {
      claimed.delete(`${k}:${period}`);
    }),
  };
  const service = new NonpaymentService(
    billing as never,
    invoices as never,
    settings as never,
    suspensions as never,
    email as never,
    ledger as never,
  );
  return { service, suspensions, email, ledger };
}

describe('NonpaymentService', () => {
  it('suspends an unpaid plan on its day and tells the account once', async () => {
    const { service, suspensions, email } = setup();
    await expect(service.process('t1', NOW)).resolves.toBe('suspended');
    expect(suspensions.suspendForNonpayment).toHaveBeenCalledWith(
      't1',
      expect.stringContaining('falta de pagamento'),
    );
    expect(email.enqueueNotice).toHaveBeenCalledTimes(1);
    expect(email.enqueueNotice.mock.calls[0]).toEqual([
      'dono@example.com',
      expect.objectContaining({
        subject: 'Sua conta foi suspensa por falta de pagamento',
      }),
    ]);
    await expect(service.process('t1', NOW)).resolves.toBe('already-suspended');
    expect(email.enqueueNotice).toHaveBeenCalledTimes(1);
  });

  it('sends the paused and warning e-mails once each before the day', async () => {
    const { service, email, suspensions } = setup();
    const paused = new Date('2026-03-08T20:00:00Z');
    await expect(service.process('t1', paused)).resolves.toBe('sent');
    await expect(service.process('t1', paused)).resolves.toBe('already-sent');
    await expect(
      service.process('t1', new Date('2026-03-21T12:00:00Z')),
    ).resolves.toBe('sent');
    expect(email.enqueueNotice).toHaveBeenCalledTimes(2);
    const subjects = email.enqueueNotice.mock.calls.map(
      (call) => (call as unknown as [string, { subject: string }])[1].subject,
    );
    expect(subjects[0]).toContain('pausado');
    expect(subjects[1]).toContain('23/03/2026');
    expect(suspensions.suspendForNonpayment).not.toHaveBeenCalled();
  });

  it('leaves alone a plan still paid, set to end, granted or switched off', async () => {
    await expect(
      setup({
        billing: { paidUntil: new Date('2026-04-01T00:00:00Z') },
      }).service.process('t1', NOW),
    ).resolves.toBe('nothing-due');
    await expect(
      setup({ billing: { cancelAtPeriodEnd: true } }).service.process(
        't1',
        NOW,
      ),
    ).resolves.toBe('not-subscribed');
    await expect(
      setup({ context: null }).service.process('t1', NOW),
    ).resolves.toBe('not-subscribed');
    await expect(
      setup({ suspendDays: 0 }).service.process('t1', NOW),
    ).resolves.toBe('off');
  });

  it('never touches an account the platform admin suspended', async () => {
    const { service, suspensions } = setup({ kind: 'admin' });
    await expect(service.process('t1', NOW)).resolves.toBe('already-suspended');
    await expect(service.reactivateIfSettled('t1', NOW)).resolves.toBe(false);
    expect(suspensions.reactivateAfterPayment).not.toHaveBeenCalled();
  });

  it('still suspends when there is nobody to tell', async () => {
    const { service } = setup({ recipients: [] });
    await expect(service.process('t1', NOW)).resolves.toBe('suspended');
  });

  it('reactivates once the plan is paid, granted or moved to free', async () => {
    const unpaid = setup({ kind: 'nonpayment' });
    await expect(unpaid.service.reactivateIfSettled('t1', NOW)).resolves.toBe(
      false,
    );
    const paid = setup({
      kind: 'nonpayment',
      billing: { paidUntil: new Date('2026-04-23T12:00:00Z') },
    });
    await expect(paid.service.reactivateIfSettled('t1', NOW)).resolves.toBe(
      true,
    );
    const free = setup({ kind: 'nonpayment', plan: 'free' });
    await expect(free.service.reactivateIfSettled('t1', NOW)).resolves.toBe(
      true,
    );
    const granted = setup({
      kind: 'nonpayment',
      billing: { complimentarySince: new Date('2026-03-20T00:00:00Z') },
    });
    await expect(granted.service.reactivateIfSettled('t1', NOW)).resolves.toBe(
      true,
    );
  });

  it('gives the e-mail back to the ledger when it could not be queued', async () => {
    const { service, email, ledger } = setup();
    email.enqueueNotice.mockRejectedValueOnce(new Error('queue down'));
    await expect(
      service.process('t1', new Date('2026-03-08T20:00:00Z')),
    ).rejects.toThrow('queue down');
    expect(ledger.release).toHaveBeenCalled();
  });
});
