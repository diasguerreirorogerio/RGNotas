import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PUBLIC_ROUTE_KEY } from './application/public-route.decorator';
import { TenantSuspensionGuard } from './tenant-suspension.guard';

function contextFor(request: object, isPublic = false): ExecutionContext {
  const handler = () => undefined;
  if (isPublic) Reflect.defineMetadata(PUBLIC_ROUTE_KEY, true, handler);
  return {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('TenantSuspensionGuard', () => {
  const suspended = new Map([
    ['t-suspended', 'admin'],
    ['t-unpaid', 'nonpayment'],
  ]);
  const suspensions = { kindOf: (id: string) => suspended.get(id) ?? null };
  const policy = {
    resolve: jest.fn(async (id: string) => ({
      isAdmin: id === 'platform-admin',
      email: null,
    })),
  };
  const guard = new TenantSuspensionGuard(
    suspensions as never,
    policy as never,
    new Reflector(),
  );
  const member = (tenant: string, extra: object = {}) => ({
    authContext: {
      activeTenantId: tenant,
      authUserId: 'u-1',
      isPlatformAdmin: false,
      ...extra,
    },
    originalUrl: '/v1/companies',
  });

  beforeEach(() => policy.resolve.mockClear());

  it('lets an active account through without asking who the user is', async () => {
    await expect(
      guard.canActivate(contextFor(member('t-active'))),
    ).resolves.toBe(true);
    expect(policy.resolve).not.toHaveBeenCalled();
  });

  it('blocks a suspended account with ACCOUNT_SUSPENDED', async () => {
    const error = await guard
      .canActivate(contextFor(member('t-suspended')))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({
      code: 'ACCOUNT_SUSPENDED',
    });
  });

  it('keeps the session routes open, and never blocks the platform admin or an anonymous call', async () => {
    await expect(
      guard.canActivate(
        contextFor({
          ...member('t-suspended'),
          originalUrl: '/v1/auth/session',
        }),
      ),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(
        contextFor(member('t-suspended', { authUserId: 'platform-admin' })),
      ),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(contextFor({ originalUrl: '/v1/x' })),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(contextFor(member('t-suspended'), true)),
    ).resolves.toBe(true);
  });

  it('lets an account suspended for an unpaid plan reach only billing and plans', async () => {
    for (const path of [
      '/v1/billing/plan',
      '/v1/billing',
      '/v1/plans',
      '/v1/plans?x=1',
    ])
      await expect(
        guard.canActivate(
          contextFor({ ...member('t-unpaid'), originalUrl: path }),
        ),
      ).resolves.toBe(true);
    const error = await guard
      .canActivate(contextFor(member('t-unpaid')))
      .catch((e: unknown) => e);
    expect((error as ForbiddenException).getResponse()).toMatchObject({
      code: 'ACCOUNT_SUSPENDED_NONPAYMENT',
    });
    const billingLike = await guard
      .canActivate(
        contextFor({ ...member('t-unpaid'), originalUrl: '/v1/billingx' }),
      )
      .catch((e: unknown) => e);
    expect(billingLike).toBeInstanceOf(ForbiddenException);
  });

  it('keeps billing closed for an account the platform admin suspended', async () => {
    const error = await guard
      .canActivate(
        contextFor({
          ...member('t-suspended'),
          originalUrl: '/v1/billing/plan',
        }),
      )
      .catch((e: unknown) => e);
    expect((error as ForbiddenException).getResponse()).toMatchObject({
      code: 'ACCOUNT_SUSPENDED',
    });
  });
});
