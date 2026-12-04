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
  const reflector = new Reflector();
  const guard = new TenantSuspensionGuard(suspensions as never, reflector);
  const member = (tenant: string, extra: object = {}) => ({
    authContext: { activeTenantId: tenant, isPlatformAdmin: false, ...extra },
    originalUrl: '/v1/companies',
  });

  it('lets an active account through', () => {
    expect(guard.canActivate(contextFor(member('t-active')))).toBe(true);
  });

  it('blocks a suspended account with ACCOUNT_SUSPENDED', () => {
    try {
      guard.canActivate(contextFor(member('t-suspended')));
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: 'ACCOUNT_SUSPENDED',
      });
    }
  });

  it('keeps the session routes open, and never blocks the platform admin or an anonymous call', () => {
    expect(
      guard.canActivate(
        contextFor({
          ...member('t-suspended'),
          originalUrl: '/v1/auth/session',
        }),
      ),
    ).toBe(true);
    expect(
      guard.canActivate(
        contextFor(member('t-suspended', { isPlatformAdmin: true })),
      ),
    ).toBe(true);
    expect(guard.canActivate(contextFor({ originalUrl: '/v1/x' }))).toBe(true);
    expect(guard.canActivate(contextFor(member('t-suspended'), true))).toBe(
      true,
    );
  });
});
