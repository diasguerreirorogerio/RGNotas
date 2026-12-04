import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CookieAuthGuard } from './cookie-auth.guard';
import { CookiePolicyService } from './cookie-policy.service';

const policy = new CookiePolicyService();
const S = policy.name('session');
const I = policy.name('impersonation');
const future = new Date(Date.now() + 60_000);
const own = {
  id: 'own',
  authUserId: 'admin-1',
  activeTenantId: 'ta',
  expiresAt: future,
};
const viewing = {
  id: 'imp',
  authUserId: 'u1',
  activeTenantId: 't1',
  expiresAt: future,
  impersonatorUserId: 'admin-1',
  impersonationReason: 'suporte',
};

function build(sessions: Record<string, unknown>) {
  const service = {
    validateSession: jest.fn(async (token: string) => sessions[token] ?? null),
  };
  const contexts = {
    buildForAuthUser: jest.fn(
      async (authUserId: string, _p: string, tenantId?: string) => ({
        authUserId,
        activeTenantId: tenantId,
      }),
    ),
  };
  const guard = new CookieAuthGuard(
    service as never,
    contexts as never,
    policy,
    { getAllAndOverride: () => false } as unknown as Reflector,
  );
  const run = async (request: Record<string, unknown>) => {
    const context = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => request }),
    };
    await guard.canActivate(context as never);
    return request as {
      authContext: { authUserId: string; sessionId: string };
    };
  };
  return { run };
}

const cookies = (values: Record<string, string>) => ({
  headers: {},
  cookies: values,
});

describe('CookieAuthGuard: "ver como o cliente"', () => {
  it('next to the session of the admin who opened it, the request runs as the customer', async () => {
    const { run } = build({ a: own, i: viewing });
    const request = await run({
      ...cookies({ [S]: 'a', [I]: 'i' }),
      method: 'GET',
      originalUrl: '/v1/invoices',
    });
    expect(request.authContext).toMatchObject({
      authUserId: 'u1',
      sessionId: 'imp',
    });
  });

  it('the cookie alone, or next to another admin, is ignored: the own session counts', async () => {
    const { run } = build({
      b: { ...own, id: 'other', authUserId: 'admin-2' },
      i: viewing,
    });
    const request = await run({
      ...cookies({ [S]: 'b', [I]: 'i' }),
      method: 'GET',
      originalUrl: '/v1/invoices',
    });
    expect(request.authContext).toMatchObject({
      authUserId: 'admin-2',
      sessionId: 'other',
    });
    await expect(
      run({
        ...cookies({ [I]: 'i' }),
        method: 'GET',
        originalUrl: '/v1/x',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('expired: the admin is back in their own session', async () => {
    const { run } = build({ a: own });
    const request = await run({
      ...cookies({ [S]: 'a', [I]: 'gone' }),
      method: 'POST',
      originalUrl: '/v1/invoices',
    });
    expect(request.authContext.authUserId).toBe('admin-1');
  });

  it('read-only: anything but GET/HEAD/OPTIONS is 403, except signing out of it', async () => {
    const { run } = build({ a: own, i: viewing });
    const base = cookies({ [S]: 'a', [I]: 'i' });
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      await expect(
        run({ ...base, method, originalUrl: '/v1/invoices' }),
      ).rejects.toThrow(ForbiddenException);
    }
    try {
      await run({
        ...base,
        method: 'POST',
        originalUrl: '/v1/auth/session/tenant',
      });
    } catch (error) {
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: 'IMPERSONATION_READ_ONLY',
      });
    }
    await expect(
      run({ ...base, method: 'POST', originalUrl: '/v1/auth/session/logout' }),
    ).resolves.toBeDefined();
    await expect(
      run({ ...base, method: 'HEAD', originalUrl: '/v1/invoices' }),
    ).resolves.toBeDefined();
  });
});
