import { HttpException } from '@nestjs/common';
import { PlatformImpersonationService } from './platform-impersonation.service';

const actor = {
  authUserId: 'admin-1',
  email: 'admin@example.com',
  ipHash: 'ip',
} as never;

function build(
  opts: { target?: unknown; isAdmin?: boolean; member?: boolean } = {},
) {
  const sessions = {
    createImpersonationSession: jest.fn(async () => ({
      sessionToken: 'tok',
      session: { id: 's1' },
    })),
  };
  const accounts = {
    find: jest.fn(async () =>
      'target' in opts ? opts.target : { email: 'a@x.com', deletedAt: null },
    ),
    isActiveMember: jest.fn(async () => opts.member ?? true),
  };
  const policy = {
    resolve: jest.fn(async () => ({
      isAdmin: opts.isAdmin ?? false,
      email: 'admin@example.com',
    })),
  };
  const audit = { insert: jest.fn(async () => ({})) };
  const service = new PlatformImpersonationService(
    sessions as never,
    accounts as never,
    policy as never,
    audit as never,
  );
  return { service, sessions, audit };
}

const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return ((error as HttpException).getResponse() as { code: string }).code;
  }
  return 'resolved';
};

describe('PlatformImpersonationService', () => {
  it('opens a 30-minute read-only session of the customer with the reason and audits it', async () => {
    const f = build();
    const before = Date.now();
    const { sessionToken, expiresAt } = await f.service.start(
      actor,
      'u1',
      't1',
      'cliente relatou erro na tela',
    );
    expect(sessionToken).toBe('tok');
    const minutes = (expiresAt.getTime() - before) / 60_000;
    expect(minutes).toBeGreaterThanOrEqual(29.9);
    expect(minutes).toBeLessThanOrEqual(30.1);
    expect(f.sessions.createImpersonationSession).toHaveBeenCalledWith({
      authUserId: 'u1',
      activeTenantId: 't1',
      impersonatorUserId: 'admin-1',
      reason: 'cliente relatou erro na tela',
      expiresAt,
    });
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'impersonation_started',
        targetUserId: 'u1',
        targetTenantId: 't1',
        reason: 'cliente relatou erro na tela',
        success: true,
        payload: { sessionId: 's1', expiresAt: expiresAt.toISOString() },
      }),
    );
  });

  it('never for a platform admin (or oneself), a deleted account, an unknown person or a workspace they are not in', async () => {
    expect(
      await code(
        build({ isAdmin: true }).service.start(actor, 'u1', 't1', 'motivo'),
      ),
    ).toBe('CANNOT_IMPERSONATE_PLATFORM_ADMIN');
    expect(
      await code(build().service.start(actor, 'admin-1', 't1', 'motivo')),
    ).toBe('CANNOT_IMPERSONATE_PLATFORM_ADMIN');
    expect(
      await code(
        build({ target: { email: 'x', deletedAt: new Date() } }).service.start(
          actor,
          'u1',
          't1',
          'motivo',
        ),
      ),
    ).toBe('ACCOUNT_ALREADY_DELETED');
    expect(
      await code(
        build({ target: null }).service.start(actor, 'u1', 't1', 'motivo'),
      ),
    ).toBe('RESOURCE_NOT_FOUND');
    const f = build({ member: false });
    expect(await code(f.service.start(actor, 'u1', 't2', 'motivo'))).toBe(
      'RESOURCE_NOT_FOUND',
    );
    expect(f.sessions.createImpersonationSession).not.toHaveBeenCalled();
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        payload: { error: 'RESOURCE_NOT_FOUND' },
      }),
    );
  });

  it('audits the end with the admin as the actor', async () => {
    const f = build();
    await f.service.ended({
      name: 'auth.impersonation.ended',
      sessionId: 's1',
      impersonatorUserId: 'admin-1',
      authUserId: 'u1',
      tenantId: 't1',
      occurredAt: new Date(),
    });
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'admin-1',
        actorEmail: 'admin@example.com',
        action: 'impersonation_ended',
        targetUserId: 'u1',
        targetTenantId: 't1',
        payload: { sessionId: 's1' },
      }),
    );
  });
});
