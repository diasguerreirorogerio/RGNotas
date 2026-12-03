import type { TenantWorkDiscovery } from '@/infra/persistence/typeorm/tenant-work-discovery';
import type { BillingProvider } from '../domain/billing-provider.port';
import type { BillingRepository } from '../domain/billing.repository';
import { BillingService } from './billing.service';

const body = Buffer.from('{"id":"evt"}');
const DAY = 86_400_000;
const FUTURE = new Date(Date.now() + 20 * DAY);

function build(
  complimentary: { since: Date | null; until: Date | null },
  sub: { status: string; planSlug: string } = {
    status: 'canceled',
    planSlug: 'equipe',
  },
) {
  const billing = {
    stripeCustomerId: 'cus_1',
    stripeSubscriptionId: 'sub_1',
    stripeStatus: null,
    paidUntil: null,
    complimentarySince: complimentary.since,
    complimentaryUntil: complimentary.until,
  };
  const repository = {
    customerTenant: jest.fn().mockResolvedValue('tenant-1'),
    locked: jest.fn((_t: string, work: () => Promise<void>) => work()),
    lockedProviderEvent: jest.fn(),
    eventSeen: jest.fn().mockResolvedValue(false),
    recordEvent: jest.fn().mockResolvedValue(undefined),
    billing: jest.fn().mockResolvedValue(billing),
    plan: jest.fn(async (slug: string) => ({
      id: `plan-${slug}`,
      slug,
      active: true,
    })),
    current: jest.fn().mockResolvedValue({
      plan: { id: 'plan-empresa', slug: 'empresa' },
      period: { authorized: 0, reserved: 0, included: 600 },
    }),
    setPlan: jest.fn().mockResolvedValue(undefined),
    saveBilling: jest.fn().mockResolvedValue(undefined),
    savePeriod: jest.fn().mockResolvedValue(undefined),
  };
  const provider = {
    verifyEvent: jest.fn().mockReturnValue({
      id: 'evt_1',
      type: 'customer.subscription.deleted',
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
    }),
    subscription: jest.fn().mockResolvedValue({
      id: 'sub_1',
      customerId: 'cus_1',
      status: sub.status,
      planSlug: sub.planSlug,
      paidPlanSlug: sub.planSlug,
      periodStart: new Date(),
      periodEnd: FUTURE,
      paidUntil: FUTURE,
      included: 250,
      cancelAtPeriodEnd: false,
      pendingPlanSlug: null,
    }),
  };
  const service = new BillingService(
    {} as TenantWorkDiscovery,
    repository as unknown as BillingRepository,
    provider as unknown as BillingProvider,
  );
  return { service, repository };
}

describe('BillingService: plan granted by the platform admin', () => {
  it('a cancelled Stripe subscription does not take a granted plan back to Free', async () => {
    const f = build({ since: new Date(Date.now() - DAY), until: null });
    await f.service.webhook(body, 'sig');
    expect(f.repository.setPlan).not.toHaveBeenCalled();
  });

  it('a paid Stripe subscription does not replace the granted plan nor its allowance', async () => {
    const f = build(
      { since: new Date(Date.now() - DAY), until: FUTURE },
      { status: 'active', planSlug: 'equipe' },
    );
    await f.service.webhook(body, 'sig');
    expect(f.repository.setPlan).not.toHaveBeenCalled();
    expect(f.repository.savePeriod).not.toHaveBeenCalled();
  });

  it('after the grant ends, Stripe drives the plan again', async () => {
    const f = build({
      since: new Date(Date.now() - 40 * DAY),
      until: new Date(Date.now() - DAY),
    });
    await f.service.webhook(body, 'sig');
    expect(f.repository.setPlan).toHaveBeenCalledWith('tenant-1', 'plan-free');
  });

  it('counts as a live plan, so no checkout is offered on top of it', async () => {
    const f = build({ since: new Date(Date.now() - DAY), until: null });
    await expect(f.service.hasLiveEntitlement('tenant-1')).resolves.toBe(true);
  });
});
