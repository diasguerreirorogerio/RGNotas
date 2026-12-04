import { PLATFORM_ADMIN_ONLY } from '@/modules/auth/platform-admin-only.decorator';
import { PlatformOverviewController } from './platform-overview.controller';
import type { PlatformOverviewReadRepository } from '../infra/read/platform-overview.read-repository';
import type { PlatformBusinessReadRepository } from '../infra/read/platform-business.read-repository';

describe('PlatformOverviewController', () => {
  it('devolve { data: snapshot } e tem PLATFORM_ADMIN_ONLY', async () => {
    const snapshot = { users: { total: 1 } };
    const repo = {
      snapshot: jest.fn().mockResolvedValue(snapshot),
    } as unknown as PlatformOverviewReadRepository;
    const controller = new PlatformOverviewController(
      repo,
      {} as PlatformBusinessReadRepository,
    );
    await expect(controller.overview()).resolves.toEqual({ data: snapshot });
    expect(repo.snapshot).toHaveBeenCalledWith(expect.any(Date));
    expect(
      Reflect.getMetadata(PLATFORM_ADMIN_ONLY, PlatformOverviewController),
    ).toBe(true);
    expect(Reflect.getMetadata('path', PlatformOverviewController)).toBe(
      'platform/overview',
    );
  });

  it('devolve { data: metrics } em /business', async () => {
    const metrics = { subscriptions: { mrrCents: 100 } };
    const business = {
      snapshot: jest.fn().mockResolvedValue(metrics),
    } as unknown as PlatformBusinessReadRepository;
    const controller = new PlatformOverviewController(
      {} as PlatformOverviewReadRepository,
      business,
    );
    await expect(controller.businessMetrics()).resolves.toEqual({
      data: metrics,
    });
    expect(business.snapshot).toHaveBeenCalledWith(expect.any(Date));
  });
});
