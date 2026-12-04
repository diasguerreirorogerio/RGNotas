import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PUBLIC_ROUTE_KEY } from '@/modules/auth/application/public-route.decorator';
import { ApplicationError } from '@/shared/errors/application-error';
import { MaintenanceGuard } from './maintenance.guard';

function contextFor(request: object, isPublic = false): ExecutionContext {
  const handler = () => undefined;
  if (isPublic) Reflect.defineMetadata(PUBLIC_ROUTE_KEY, true, handler);
  return {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('MaintenanceGuard', () => {
  let maintenance = { enabled: false, message: null as string | null };
  const communication = { maintenance: () => maintenance };
  const policy = {
    resolve: jest.fn(async (id: string) => ({
      isAdmin: id === 'platform-admin',
      email: null,
    })),
  };
  const guard = new MaintenanceGuard(
    communication as never,
    policy as never,
    new Reflector(),
  );
  const user = (authUserId = 'u-1', originalUrl = '/v1/companies') => ({
    authContext: { authUserId, isPlatformAdmin: false },
    originalUrl,
  });

  beforeEach(() => {
    maintenance = { enabled: false, message: null };
    policy.resolve.mockClear();
  });

  it('does nothing while maintenance is off', async () => {
    await expect(guard.canActivate(contextFor(user()))).resolves.toBe(true);
    expect(policy.resolve).not.toHaveBeenCalled();
  });

  it('answers 503 MAINTENANCE with the admin message', async () => {
    maintenance = { enabled: true, message: 'Voltamos às 23h.' };
    const error = await guard
      .canActivate(contextFor(user()))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApplicationError);
    expect(error).toMatchObject({
      code: 'ERROR_MAINTENANCE',
      kind: 'dependency',
      retryable: true,
      expected: true,
      safeMessage: 'Voltamos às 23h.',
    });
  });

  it('keeps public routes, the session, anonymous calls and the platform admin working', async () => {
    maintenance = { enabled: true, message: null };
    await expect(guard.canActivate(contextFor(user(), true))).resolves.toBe(
      true,
    );
    await expect(
      guard.canActivate(contextFor(user('u-1', '/v1/auth/session'))),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(contextFor({ originalUrl: '/v1/x' })),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(contextFor(user('platform-admin'))),
    ).resolves.toBe(true);
  });
});
