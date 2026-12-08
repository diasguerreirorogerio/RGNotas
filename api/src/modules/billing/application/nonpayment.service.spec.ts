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
  const saved: Record<string, unknown>[] = [];
  const billing = {
    current: jest.fn(async () => ({
      plan: { slug: overrides.plan ?? 'pro' },
      billing: overrides.billing === null ? null : billingRow,
    })),
    billing: jest.fn(async () =>
      overrides.billing === null ? null : billingRow,
    ),
    locked: jest.fn(async (_t: string, work: () => Promise<unknown>) => work()),
    saveBilling: jest.fn(async (_t: string, patch: Record<string, unknown>) => {
      saved.push(patch);
      Object.assign(billingRow, patch);
    }),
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
  const email = {
    enqueueNotice: jest.fn(async (_to: string, _message: object) => undefined),
  };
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
  return { service, suspensions, email, ledger, saved };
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

  describe('hold ("dar mais dias")', () => {
    it('stops the notices and the suspension until the hold ends', async () => {
      const { service, suspensions, email, saved } = setup();
      await expect(service.hold('t1', 10, NOW)).resolves.toEqual({
        holdUntil: '2026-04-02',
        reactivated: false,
      });
      expect(saved).toEqual([{ nonpaymentHoldUntil: '2026-04-02' }]);
      await expect(service.process('t1', NOW)).resolves.toBe('nothing-due');
      expect(suspensions.suspendForNonpayment).not.toHaveBeenCalled();
      expect(email.enqueueNotice).not.toHaveBeenCalled();
      await expect(
        service.process('t1', new Date('2026-04-02T12:00:00Z')),
      ).resolves.toBe('suspended');
    });

    it('adds to a hold that still lasts', async () => {
      const { service } = setup({
        billing: { nonpaymentHoldUntil: '2026-03-30' },
      });
      await expect(service.hold('t1', 5, NOW)).resolves.toMatchObject({
        holdUntil: '2026-04-04',
      });
    });

    it('lifts a suspension for nonpayment, never the admin one', async () => {
      const suspended = setup({ kind: 'nonpayment' });
      await expect(suspended.service.hold('t1', 7, NOW)).resolves.toEqual({
        holdUntil: '2026-03-30',
        reactivated: true,
      });
      const byAdmin = setup({ kind: 'admin' });
      await expect(byAdmin.service.hold('t1', 7, NOW)).resolves.toMatchObject({
        reactivated: false,
      });
      expect(byAdmin.suspensions.reactivateAfterPayment).not.toHaveBeenCalled();
    });
  });

  describe('resend ("reenviar cobrança")', () => {
    it('sends the notice for where the account stands, once an hour', async () => {
      const { service, email } = setup();
      const warnDay = new Date('2026-03-21T12:00:00Z');
      await expect(service.resend('t1', warnDay)).resolves.toBe('sent');
      expect(email.enqueueNotice.mock.calls[0]?.[1]).toEqual(
        expect.objectContaining({ subject: expect.stringMatching(/suspens/i) }),
      );
      await expect(service.resend('t1', warnDay)).resolves.toBe(
        'recently-sent',
      );
      await expect(
        service.resend('t1', new Date('2026-03-21T13:05:00Z')),
      ).resolves.toBe('sent');
    });

    it('also goes after the automatic notice of the same stage', async () => {
      const { service, email } = setup();
      const day = new Date('2026-03-10T12:00:00Z');
      await expect(service.process('t1', day)).resolves.toBe('sent');
      await expect(service.resend('t1', day)).resolves.toBe('sent');
      expect(email.enqueueNotice).toHaveBeenCalledTimes(2);
    });

    it('sends the suspended notice to a suspended account', async () => {
      const { service, email } = setup({ kind: 'nonpayment' });
      await expect(service.resend('t1', NOW)).resolves.toBe('sent');
      expect(email.enqueueNotice.mock.calls[0]?.[1]).toEqual(
        expect.objectContaining({
          subject: 'Sua conta foi suspensa por falta de pagamento',
        }),
      );
    });

    it('refuses when nothing is owed, nobody gets it, or the suspension is off', async () => {
      await expect(
        setup({ context: null }).service.resend('t1', NOW),
      ).resolves.toBe('nothing-due');
      await expect(
        setup({ billing: { cancelAtPeriodEnd: true } }).service.resend(
          't1',
          NOW,
        ),
      ).resolves.toBe('nothing-due');
      await expect(
        setup({ recipients: [] }).service.resend('t1', NOW),
      ).resolves.toBe('no-recipient');
      await expect(
        setup({ suspendDays: 0 }).service.resend('t1', NOW),
      ).resolves.toBe('off');
    });
  });
});
