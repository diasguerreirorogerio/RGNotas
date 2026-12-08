import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { AuthSession } from '../domain/auth-session';
import {
  CookieSessionService,
  MAX_WEB_SESSIONS,
} from './cookie-session.service';

const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function build() {
  const sessions = {
    save: jest.fn((value: AuthSession) => Promise.resolve(value)),
    trimActiveWeb: jest.fn().mockResolvedValue(0),
    findActiveBySessionTokenHash: jest.fn(),
    touch: jest.fn().mockResolvedValue(undefined),
    listActiveWeb: jest.fn(),
    revokeOwnWeb: jest.fn(),
    revokeAllForUser: jest.fn().mockResolvedValue(2),
  };
  return {
    sessions,
    service: new CookieSessionService(sessions as never, {} as never),
  };
}

describe('CookieSessionService: sessions and devices', () => {
  it('keeps the other browsers signed in and only trims past the limit', async () => {
    const { service, sessions } = build();
    const { session } = await service.createSession({
      authUserId: 'u1',
      activeTenantId: 't1',
      userAgent: CHROME,
      ipPrefix: '187.12.34.x',
      loginMethod: 'magic-link',
      expiresAt: new Date('2030-01-01'),
    });
    expect(sessions.revokeAllForUser).not.toHaveBeenCalled();
    expect(sessions.trimActiveWeb).toHaveBeenCalledWith('u1', MAX_WEB_SESSIONS);
    expect(session).toMatchObject({
      userAgent: CHROME,
      ipPrefix: '187.12.34.x',
      loginMethod: 'magic-link',
    });
    expect(session.lastSeenAt).toBeInstanceOf(Date);
  });

  it('records the last use at most every few minutes and never fails the request on it', async () => {
    const { service, sessions } = build();
    sessions.findActiveBySessionTokenHash.mockResolvedValueOnce({
      id: 's1',
      lastSeenAt: new Date(),
    });
    await service.validateSession('token');
    expect(sessions.touch).not.toHaveBeenCalled();
    sessions.findActiveBySessionTokenHash.mockResolvedValueOnce({
      id: 's1',
      lastSeenAt: new Date(Date.now() - 600_000),
    });
    sessions.touch.mockRejectedValueOnce(new Error('db down'));
    await expect(service.validateSession('token')).resolves.toMatchObject({
      id: 's1',
    });
    expect(sessions.touch).toHaveBeenCalledWith(
      's1',
      expect.any(Date),
      300_000,
    );
  });

  it('lists the devices with the current one marked', async () => {
    const { service, sessions } = build();
    const created = new Date('2026-01-01T10:00:00Z');
    sessions.listActiveWeb.mockResolvedValue([
      {
        id: 's1',
        userAgent: CHROME,
        ipPrefix: '1.2.3.x',
        loginMethod: 'oauth-google',
        createdAt: created,
        lastSeenAt: null,
        expiresAt: created,
      },
      {
        id: 's2',
        userAgent: null,
        createdAt: created,
        lastSeenAt: created,
        expiresAt: created,
      },
    ]);
    const list = await service.listDevices('u1', 's2');
    expect(list[0]).toMatchObject({
      id: 's1',
      browser: 'Chrome',
      os: 'Windows',
      loginMethod: 'oauth-google',
      lastSeenAt: created,
      current: false,
    });
    expect(list[1]).toMatchObject({
      id: 's2',
      browser: null,
      current: true,
      ipPrefix: null,
    });
  });

  it("ends another session, never the current one, and only the person's own", async () => {
    const { service, sessions } = build();
    await expect(service.revokeDevice('u1', 's1', 's1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    sessions.revokeOwnWeb.mockResolvedValueOnce(false);
    await expect(service.revokeDevice('u1', 's9', 's1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    sessions.revokeOwnWeb.mockResolvedValueOnce(true);
    await service.revokeDevice('u1', 's2', 's1');
    expect(sessions.revokeOwnWeb).toHaveBeenLastCalledWith('s2', 'u1');
    await expect(service.revokeOtherDevices('u1', 's1')).resolves.toBe(2);
    expect(sessions.revokeAllForUser).toHaveBeenCalledWith(
      'u1',
      'other_sessions_revoked',
      's1',
    );
  });
});
