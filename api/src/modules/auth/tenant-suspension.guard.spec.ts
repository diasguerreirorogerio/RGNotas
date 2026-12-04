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
  const suspended = new Set(['t-suspended']);
  const suspensions = { isSuspended: (id: string) => suspended.has(id) };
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
});
