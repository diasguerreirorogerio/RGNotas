import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { McpAuthGuard } from './mcp-auth.guard';

function contextFor(request: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => ({ setHeader: jest.fn() }),
    }),
  } as unknown as ExecutionContext;
}

describe('McpAuthGuard', () => {
  const authService = {
    validateAccessToken: jest.fn(async () => ({
      sub: 'user-1',
      tenant_id: 'tenant-1',
      scopes: ['nfse.invoices.view'],
    })),
  };
  const urls = { resourceMetadataUrl: () => 'https://api.test/meta' };

  it('turns a valid token into the auth context', async () => {
    const request: Record<string, unknown> = {
      headers: { authorization: 'Bearer token' },
    };
    const guard = new McpAuthGuard(
      authService as never,
      urls as never,
      {
        isSuspended: () => false,
      } as never,
    );
    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.authContext).toMatchObject({ activeTenantId: 'tenant-1' });
  });

  it('blocks the token of a suspended account with ACCOUNT_SUSPENDED', async () => {
    const request: Record<string, unknown> = {
      headers: { authorization: 'Bearer token' },
    };
    const guard = new McpAuthGuard(
      authService as never,
      urls as never,
      {
        isSuspended: (id: string) => id === 'tenant-1',
      } as never,
    );
    const error = await guard
      .canActivate(contextFor(request))
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({
      code: 'ACCOUNT_SUSPENDED',
    });
    expect(request.authContext).toBeUndefined();
  });
});
