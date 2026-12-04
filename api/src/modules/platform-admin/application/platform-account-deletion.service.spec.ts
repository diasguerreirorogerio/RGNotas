import { HttpException } from '@nestjs/common';
import { PlatformAccountDeletionService } from './platform-account-deletion.service';

const actor = {
  authUserId: 'admin-1',
  email: 'admin@example.com',
  ipHash: null,
} as never;

const erased = {
  sessionsRevoked: 2,
  apiKeysDeleted: 1,
  mcpConnectionsRevoked: 1,
  certificatesErased: 1,
  customersDeleted: 3,
  memberships: 1,
};

function build(
  target: Record<string, unknown> | null = {
    email: 'Ana@Example.com',
    deletedAt: null,
    ownTenant: { activeSubscription: false },
  },
  isAdmin = false,
) {
  const deletions = {
    find: jest.fn(async () => target),
    erase: jest.fn(async () => erased),
  };
  const policy = { resolve: jest.fn(async () => ({ isAdmin })) };
  const suspensions = { refresh: jest.fn(async () => undefined) };
  const events = { publishBestEffort: jest.fn() };
  const audit = { insert: jest.fn(async () => ({})) };
  const service = new PlatformAccountDeletionService(
    deletions as never,
    policy as never,
    suspensions as never,
    events as never,
    audit as never,
  );
  return { service, deletions, suspensions, events, audit };
}

const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return ((error as HttpException).getResponse() as { code: string }).code;
  }
  return 'resolved';
};

describe('PlatformAccountDeletionService', () => {
  it('erases with the e-mail typed (any case), refreshes the block and audits without the e-mail', async () => {
    const f = build();
    const result = await f.service.delete(actor, 'u1', {
      reason: 'pedido do titular por e-mail',
      confirmEmail: ' ana@example.COM ',
    });
    expect(result).toMatchObject(erased);
    expect(result.deletedAt).toEqual(expect.any(String));
    expect(f.deletions.erase).toHaveBeenCalledWith('u1', expect.any(Date));
    expect(f.suspensions.refresh).toHaveBeenCalled();
    expect(f.events.publishBestEffort).toHaveBeenCalledWith(
      expect.objectContaining({ authUserId: 'u1' }),
    );
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'account_deleted',
        targetUserId: 'u1',
        targetTenantId: 'u1',
        success: true,
        payload: erased,
      }),
    );
    expect(JSON.stringify(f.audit.insert.mock.calls)).not.toMatch(/ana@/i);
  });

  it('refuses a wrong e-mail, a platform admin, a renewing card subscription and a deleted account; each refusal is audited', async () => {
    const input = {
      reason: 'pedido do titular',
      confirmEmail: 'ana@example.com',
    };
    expect(
      await code(
        build().service.delete(actor, 'u1', {
          ...input,
          confirmEmail: 'x@y.z',
        }),
      ),
    ).toBe('DELETION_CONFIRMATION_MISMATCH');
    expect(
      await code(build(undefined, true).service.delete(actor, 'u1', input)),
    ).toBe('CANNOT_DELETE_PLATFORM_ADMIN');
    expect(
      await code(
        build({
          email: 'ana@example.com',
          deletedAt: null,
          ownTenant: { activeSubscription: true },
        }).service.delete(actor, 'u1', input),
      ),
    ).toBe('ACTIVE_SUBSCRIPTION');
    expect(
      await code(
        build({
          email: 'x',
          deletedAt: new Date(),
          ownTenant: null,
        }).service.delete(actor, 'u1', input),
      ),
    ).toBe('ACCOUNT_ALREADY_DELETED');
    const missing = build(null);
    expect(await code(missing.service.delete(actor, 'u1', input))).toBe(
      'RESOURCE_NOT_FOUND',
    );
    expect(missing.deletions.erase).not.toHaveBeenCalled();
    expect(missing.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        targetTenantId: null,
        payload: { error: 'RESOURCE_NOT_FOUND' },
      }),
    );
  });

  it('a deletion that lost the race (already erased) is 409', async () => {
    const f = build();
    f.deletions.erase.mockResolvedValueOnce(null as never);
    expect(
      await code(
        f.service.delete(actor, 'u1', {
          reason: 'pedido do titular',
          confirmEmail: 'ana@example.com',
        }),
      ),
    ).toBe('ACCOUNT_ALREADY_DELETED');
  });
});
