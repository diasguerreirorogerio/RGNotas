import { SelfHostedPlanReleaser } from './self-hosted-plan-releaser.service';

function setup(moved = 3, plans = true) {
  const repo = {
    findBySlug: jest.fn(async (slug: string) =>
      plans ? { id: `id-${slug}`, slug } : null,
    ),
  };
  const tenantPlans = {
    moveTenantsBetween: jest.fn().mockResolvedValue(moved),
  };
  return {
    tenantPlans,
    service: new SelfHostedPlanReleaser(repo as never, tenantPlans as never),
  };
}

describe('SelfHostedPlanReleaser', () => {
  it('moves every tenant on the self-hosted plan to Free', async () => {
    const f = setup();
    await expect(f.service.releaseTenants()).resolves.toBe(3);
    expect(f.tenantPlans.moveTenantsBetween).toHaveBeenCalledWith(
      'id-self-hosted',
      'id-free',
    );
  });

  it('does nothing when a plan is missing', async () => {
    const f = setup(0, false);
    await expect(f.service.releaseTenants()).resolves.toBe(0);
    expect(f.tenantPlans.moveTenantsBetween).not.toHaveBeenCalled();
  });
});
