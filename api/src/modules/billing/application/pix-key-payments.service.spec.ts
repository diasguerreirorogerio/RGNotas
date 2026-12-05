import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PricingService } from '@/modules/plans/application/pricing.service';
import { crc16 } from '../domain/pix-br-code';
import { MemoryPaymentIntentStore } from './memory-payment-intent-store.testing';
import { PixKeyPaymentsService } from './pix-key-payments.service';

const TENANT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-02T15:00:00Z');

function setup(
  opts: {
    ready?: boolean;
    billing?: Record<string, unknown> | null;
    planSlug?: string;
    noticeDays?: number[];
  } = {},
) {
  const store = new MemoryPaymentIntentStore();
  const fulfillment = { apply: jest.fn().mockResolvedValue(undefined) };
  const billing = {
    locked: jest.fn((_t: string, work: () => Promise<unknown>) =>
      store.transaction(work),
    ),
    current: jest.fn().mockResolvedValue({
      plan: { slug: opts.planSlug ?? 'solo' },
      billing:
        opts.billing === undefined
          ? {
              stripeSubscriptionId: null,
              complimentarySince: null,
              complimentaryUntil: null,
              paidUntil: new Date('2026-12-06T00:00:00Z'),
            }
          : opts.billing,
    }),
  };
  const settings = {
    pixKeyConfig: () => ({
      ready: opts.ready ?? true,
      key: 'pix@exemplo.com',
      name: 'Ana Souza',
      city: 'Goiania',
    }),
    renewalNoticeConfig: () => ({
      enabled: true,
      days: opts.noticeDays ?? [7, 1],
      graceDays: 7,
    }),
  };
  const service = new PixKeyPaymentsService(
    store,
    fulfillment as never,
    new PricingService(),
    billing as never,
    settings as never,
  );
  return { service, store, fulfillment, billing };
}

describe('PixKeyPaymentsService', () => {
  // The replay check reads the clock: pin it to NOW so the fixed dates never expire.
  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW.getTime()));
  afterEach(() => jest.restoreAllMocks());

  it('creates a static QR with the amount, a txid and a valid CRC', async () => {
    const f = setup();
    const checkout = await f.service.start(
      TENANT,
      { kind: 'avulso', units: 10 },
      'k1',
      NOW,
    );
    const [row] = f.store.rows;
    expect(row).toMatchObject({
      provider: 'pix_key',
      providerRef: checkout.txid,
      status: 'pending',
      units: 10,
      amountCents: 989, // 10 × 99 minus 1 identifying cent
    });
    expect(checkout).toMatchObject({
      method: 'pix',
      static: true,
      amountCents: 989,
      paymentId: row.id,
      paymentLinkUrl: '',
    });
    expect(checkout.brCode).toContain('0115pix@exemplo.com');
    expect(checkout.brCode).toContain('54049.89');
    expect(checkout.brCode).toContain(`05${'12'}${checkout.txid}`);
    expect(checkout.brCode!.slice(-4)).toBe(
      crc16(checkout.brCode!.slice(0, -4)),
    );
    expect(checkout.brCode).not.toMatch(/rg ?notas/i);
  });

  it('takes the coupon off the price and keeps it on the payment', async () => {
    const f = setup();
    const price = new PricingService().calculateQuote(
      'solo',
      'monthly',
    ).chargeTotalCents;
    const checkout = await f.service.start(
      TENANT,
      {
        kind: 'plan',
        planSlug: 'solo',
        cycle: 'monthly',
        coupon: {
          id: 'c-1',
          code: 'BEMVINDO',
          description: null,
          percentOff: null,
          amountOffCents: 1000,
          planSlugs: [],
          cycles: 'any',
          maxRedemptions: null,
          expiresAt: null,
          active: true,
          createdAt: NOW,
        },
      },
      'k1',
      NOW,
    );
    expect(checkout.amountCents).toBe(price - 1000 - 1);
    expect(f.store.rows[0]).toMatchObject({
      couponId: 'c-1',
      discountCents: 1000,
    });
    // The same purchase without the coupon is a different QR.
    const plain = await f.service.start(
      TENANT,
      { kind: 'plan', planSlug: 'solo', cycle: 'monthly' },
      'k2',
      NOW,
    );
    expect(plain.paymentId).not.toBe(checkout.paymentId);
  });

  it('gives each waiting payment its own amount, across tenants', async () => {
    const f = setup();
    await f.service.start(TENANT, { kind: 'avulso', units: 10 }, 'k1', NOW);
    await f.service.start(OTHER, { kind: 'avulso', units: 10 }, 'k2', NOW);
    expect(f.store.rows.map((r) => r.amountCents)).toEqual([989, 988]);
  });

  it('replays the same key and reuses the same purchase still waiting', async () => {
    const f = setup();
    const first = await f.service.start(
      TENANT,
      { kind: 'plan', planSlug: 'solo', cycle: 'monthly' },
      'k1',
      NOW,
    );
    const replay = await f.service.start(
      TENANT,
      { kind: 'plan', planSlug: 'solo', cycle: 'monthly' },
      'k1',
      NOW,
    );
    const reused = await f.service.start(
      TENANT,
      { kind: 'plan', planSlug: 'solo', cycle: 'monthly' },
      'k2',
      NOW,
    );
    expect(replay.paymentId).toBe(first.paymentId);
    expect(reused.paymentId).toBe(first.paymentId);
    expect(f.store.rows).toHaveLength(1);
    await expect(
      f.service.start(TENANT, { kind: 'avulso', units: 5 }, 'k1', NOW),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses when switched off, and a purchase below the minimum', async () => {
    await expect(
      setup({ ready: false }).service.start(
        TENANT,
        { kind: 'avulso', units: 5 },
        'k',
        NOW,
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(
      setup().service.start(TENANT, { kind: 'avulso', units: 1 }, 'k', NOW),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('confirms once: marks paid, keeps the statement entry and delivers in the same lock', async () => {
    const f = setup();
    const { paymentId } = await f.service.start(
      TENANT,
      { kind: 'avulso', units: 10 },
      'k1',
      NOW,
    );
    await f.service.confirm(paymentId!, 'fit-1', NOW);
    expect(f.billing.locked).toHaveBeenCalledWith(TENANT, expect.any(Function));
    expect(f.fulfillment.apply).toHaveBeenCalledTimes(1);
    expect(f.store.rows[0]).toMatchObject({ status: 'paid', paidAt: NOW });
    expect(f.store.rows[0].checkout?.statementRef).toBe('fit-1');
    await expect(
      f.service.confirm(paymentId!, null, NOW),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(f.fulfillment.apply).toHaveBeenCalledTimes(1);
  });

  it('never uses one statement entry twice', async () => {
    const f = setup();
    const a = await f.service.start(
      TENANT,
      { kind: 'avulso', units: 10 },
      'k1',
      NOW,
    );
    const b = await f.service.start(
      OTHER,
      { kind: 'avulso', units: 10 },
      'k2',
      NOW,
    );
    await f.service.confirm(a.paymentId!, 'fit-1', NOW);
    await expect(
      f.service.confirm(b.paymentId!, 'fit-1', NOW),
    ).rejects.toMatchObject({ response: { code: 'STATEMENT_ENTRY_USED' } });
  });

  it('undoes the payment when delivery fails', async () => {
    const f = setup();
    const { paymentId } = await f.service.start(
      TENANT,
      { kind: 'avulso', units: 10 },
      'k1',
      NOW,
    );
    f.fulfillment.apply.mockRejectedValueOnce(new Error('boom'));
    await expect(f.service.confirm(paymentId!, null, NOW)).rejects.toThrow(
      'boom',
    );
    expect(f.store.rows[0].status).toBe('pending');
  });

  it('rejects a waiting payment, and only pix_key payments', async () => {
    const f = setup();
    const { paymentId } = await f.service.start(
      TENANT,
      { kind: 'avulso', units: 10 },
      'k1',
      NOW,
    );
    await f.service.reject(paymentId!);
    expect(f.store.rows[0].status).toBe('cancelled');
    await expect(f.service.reject(paymentId!)).rejects.toBeInstanceOf(
      ConflictException,
    );
    f.store.rows.push({
      ...f.store.rows[0],
      id: 'w1',
      provider: 'woovi',
      providerRef: 'x',
      status: 'pending',
    });
    await expect(f.service.confirm('w1', null, NOW)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('reads a statement and proposes matches without changing anything', async () => {
    const f = setup();
    const { paymentId } = await f.service.start(
      TENANT,
      { kind: 'avulso', units: 10 },
      'k1',
      NOW,
    );
    const csv =
      'Data,Valor,Identificador,Descrição\n03/12/2026,9.89,fit-9,Transferência recebida pelo Pix\n03/12/2026,9.90,fit-8,Outro\n';
    const review = await f.service.reviewStatement(csv, NOW);
    expect(review.credits).toBe(2);
    expect(review.matches).toEqual([
      expect.objectContaining({
        paymentId,
        status: 'matched',
        credit: expect.objectContaining({ ref: 'fit-9', amountCents: 989 }),
      }),
    ]);
    expect(f.store.rows[0].status).toBe('pending');
    await expect(
      f.service.reviewStatement('nada,aqui\n1,2', NOW),
    ).rejects.toMatchObject({ response: { code: 'STATEMENT_UNREADABLE' } });
  });

  describe('renewal', () => {
    it('is allowed in the last 7 days of the same plan', async () => {
      expect(await setup().service.renewalAllowed(TENANT, 'solo', NOW)).toBe(
        true,
      );
      expect(await setup().service.renewalAllowed(TENANT, 'equipe', NOW)).toBe(
        false,
      );
    });
    it('is not allowed far from the end, over a card subscription or a complimentary plan', async () => {
      const base = {
        stripeSubscriptionId: null,
        complimentarySince: null,
        complimentaryUntil: null,
        paidUntil: new Date('2026-12-20T00:00:00Z'),
      };
      expect(
        await setup({ billing: base }).service.renewalAllowed(
          TENANT,
          'solo',
          NOW,
        ),
      ).toBe(false);
      expect(
        await setup({
          billing: {
            ...base,
            paidUntil: new Date('2026-12-05'),
            stripeSubscriptionId: 'sub',
          },
        }).service.renewalAllowed(TENANT, 'solo', NOW),
      ).toBe(false);
      expect(
        await setup({
          billing: {
            ...base,
            paidUntil: new Date('2026-12-05'),
            complimentarySince: new Date('2026-01-01'),
          },
        }).service.renewalAllowed(TENANT, 'solo', NOW),
      ).toBe(false);
    });
    it('opens with the first renewal notice when it comes before 7 days', async () => {
      const billing = {
        stripeSubscriptionId: null,
        complimentarySince: null,
        complimentaryUntil: null,
        paidUntil: new Date(NOW.getTime() + 12 * 86_400_000),
      };
      expect(
        await setup({ billing, noticeDays: [15, 1] }).service.renewalAllowed(
          TENANT,
          'solo',
          NOW,
        ),
      ).toBe(true);
      expect(
        await setup({ billing }).service.renewalAllowed(TENANT, 'solo', NOW),
      ).toBe(false);
    });
    it('is allowed inside the grace, never over a Pix Automático contract', async () => {
      const billing = {
        stripeSubscriptionId: null,
        complimentarySince: null,
        complimentaryUntil: null,
        paidUntil: new Date(NOW.getTime() - 2 * 86_400_000),
      };
      const late = setup({ billing });
      expect(await late.service.renewalAllowed(TENANT, 'solo', NOW)).toBe(true);
      jest
        .spyOn(late.store, 'findLiveSubscriptions')
        .mockResolvedValue([{ id: 'contract' } as never]);
      expect(await late.service.renewalAllowed(TENANT, 'solo', NOW)).toBe(
        false,
      );
    });
    it('a renewal invoice keeps its QR until the date it is given', async () => {
      const { service, store } = setup();
      const expiresAt = new Date(NOW.getTime() + 10 * 86_400_000);
      const checkout = await service.start(
        TENANT,
        { kind: 'plan', planSlug: 'solo', cycle: 'monthly' },
        'renewal:2026-12-06',
        NOW,
        { expiresAt },
      );
      expect(checkout.expiresAt).toBe(expiresAt.toISOString());
      expect(
        (await store.findByKey(TENANT, 'renewal:2026-12-06'))?.expiresAt,
      ).toEqual(expiresAt);
    });
  });
});
