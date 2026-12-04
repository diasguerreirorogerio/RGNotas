import { SessionController } from './session.controller';

const expiresAt = new Date('2030-01-01T00:00:00Z');
const viewing = {
  id: 'imp',
  authUserId: 'u1',
  activeTenantId: 't1',
  expiresAt,
  impersonatorUserId: 'admin-1',
  impersonationReason: 'cliente pediu ajuda',
};

function build() {
  const sessions = {
    generateCsrfToken: jest.fn().mockReturnValue('csrf'),
    revokeSession: jest.fn(async () => undefined),
  };
  const contexts = {
    buildForAuthUser: jest.fn(async () => ({
      availableTenants: [],
      permissions: [],
    })),
  };
  const cookies = { clear: jest.fn() };
  const users = {
    findById: jest.fn(async (id: string) =>
      id === 'admin-1'
        ? { email: 'admin@x.com' }
        : { name: 'Ana', email: 'ana@x.com' },
    ),
  };
  const policy = { resolve: jest.fn(async () => ({ isAdmin: false })) };
  const nfe = { productionEnabled: () => false };
  const events = { publishBestEffort: jest.fn() };
  const controller = new SessionController(
    sessions as never,
    contexts as never,
    cookies as never,
    users as never,
    policy as never,
    nfe as never,
    events as never,
  );
  return { controller, sessions, cookies, events };
}

describe('SessionController: "ver como o cliente"', () => {
  it('the session says who is viewing, why and until when; a normal one says nothing', async () => {
    const { controller } = build();
    const res = await controller.getSession({ authSession: viewing } as never);
    expect(res.data.isPlatformAdmin).toBe(false);
    expect(res.data.impersonation).toEqual({
      adminEmail: 'admin@x.com',
      reason: 'cliente pediu ajuda',
      expiresAt: expiresAt.toISOString(),
    });
    const own = await controller.getSession({
      authSession: { ...viewing, impersonatorUserId: null },
    } as never);
    expect(own.data.impersonation).toBeNull();
  });

  it('signing out of it ends only the customer view: the admin keeps their session', async () => {
    const { controller, sessions, cookies, events } = build();
    await controller.logout({ authSession: viewing } as never, {} as never);
    expect(sessions.revokeSession).toHaveBeenCalledWith('imp');
    expect(cookies.clear).toHaveBeenCalledTimes(1);
    expect(cookies.clear).toHaveBeenCalledWith({}, 'impersonation');
    expect(events.publishBestEffort).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'auth.impersonation.ended',
        sessionId: 'imp',
        impersonatorUserId: 'admin-1',
        authUserId: 'u1',
        tenantId: 't1',
      }),
    );
  });

  it('a normal sign-out clears both cookies', async () => {
    const { controller, cookies, events } = build();
    await controller.logout(
      { authSession: { ...viewing, impersonatorUserId: null } } as never,
      {} as never,
    );
    expect(cookies.clear).toHaveBeenCalledWith({}, 'session');
    expect(cookies.clear).toHaveBeenCalledWith({}, 'impersonation');
    expect(events.publishBestEffort).not.toHaveBeenCalled();
  });
});
