import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes, createHash } from 'crypto';
import { IAuthSessionRepository } from '../domain/auth-session.repository';
import { AuthSession } from '../domain/auth-session';
import { CsrfService } from './csrf.service';
import { parseUserAgent, type DeviceInfo } from '../domain/device';

export type SessionDevice = DeviceInfo & {
  id: string;
  loginMethod: string | null;
  ipPrefix: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  /** The session making this request. */
  current: boolean;
};

/** Browser sessions a person may keep open at once; a new one past this ends the oldest. */
export const MAX_WEB_SESSIONS = 10;
const LAST_SEEN_EVERY_MS = 5 * 60 * 1000;

@Injectable()
export class CookieSessionService {
  private readonly logger = new Logger(CookieSessionService.name);
  constructor(
    @Inject(IAuthSessionRepository)
    private readonly sessions: IAuthSessionRepository,
    private readonly csrfService: CsrfService,
  ) {}

  static hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  async createSession(input: {
    authUserId: string;
    activeTenantId: string | null;
    /** The browser's user agent (clipped), shown in Settings → Sessões e dispositivos. */
    userAgent: string | null;
    /** The IP cut to its network (see `ipPrefix`), never the full address. */
    ipPrefix?: string | null;
    loginMethod?: string | null;
    expiresAt: Date;
  }): Promise<{ sessionToken: string; session: AuthSession }> {
    const sessionToken = randomBytes(32).toString('base64url');
    const sessionTokenHash = CookieSessionService.hashToken(sessionToken);

    const now = new Date();
    const session = await this.sessions.save({
      id: crypto.randomUUID(),
      authUserId: input.authUserId,
      clientId: 'rgnotas-web',
      refreshTokenHash: null,
      kind: 'web',
      sessionTokenHash,
      activeTenantId: input.activeTenantId,
      revokedAt: null,
      expiresAt: input.expiresAt,
      createdAt: now,
      updatedAt: now,
      userAgent: input.userAgent,
      ipPrefix: input.ipPrefix ?? null,
      loginMethod: input.loginMethod ?? null,
      lastSeenAt: now,
    });
    // Several browsers may stay signed in; past the limit the oldest sessions end.
    await this.sessions.trimActiveWeb(input.authUserId, MAX_WEB_SESSIONS);

    return { sessionToken, session };
  }

  /**
   * "Ver como o cliente": a read-only browser session of the customer for the platform admin. It
   * leaves the customer's own sessions alone and lives in its own cookie, next to the admin's.
   */
  async createImpersonationSession(input: {
    authUserId: string;
    activeTenantId: string;
    impersonatorUserId: string;
    reason: string;
    expiresAt: Date;
  }): Promise<{ sessionToken: string; session: AuthSession }> {
    const sessionToken = randomBytes(32).toString('base64url');
    const now = new Date();
    const session = await this.sessions.save({
      id: crypto.randomUUID(),
      authUserId: input.authUserId,
      clientId: 'rgnotas-web',
      refreshTokenHash: null,
      kind: 'web',
      sessionTokenHash: CookieSessionService.hashToken(sessionToken),
      activeTenantId: input.activeTenantId,
      revokedAt: null,
      expiresAt: input.expiresAt,
      createdAt: now,
      updatedAt: now,
      impersonatorUserId: input.impersonatorUserId,
      impersonationReason: input.reason,
    });
    return { sessionToken, session };
  }

  async validateSession(sessionToken: string): Promise<AuthSession | null> {
    const hash = CookieSessionService.hashToken(sessionToken);
    const session = await this.sessions.findActiveBySessionTokenHash(hash);
    if (session) await this.touch(session);
    return session;
  }

  /** "Último uso" in Settings: written at most every few minutes, and never blocks the request. */
  private async touch(session: AuthSession): Promise<void> {
    const now = new Date();
    const last = session.lastSeenAt?.getTime() ?? 0;
    if (now.getTime() - last < LAST_SEEN_EVERY_MS) return;
    try {
      await this.sessions.touch(session.id, now, LAST_SEEN_EVERY_MS);
    } catch (error) {
      this.logger.warn({
        event: 'session_touch_failed',
        sessionId: session.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.sessions.revokeById(sessionId);
  }

  async revokeAllForUser(authUserId: string, reason: string): Promise<number> {
    return this.sessions.revokeAllForUser(authUserId, reason);
  }

  /** Settings → Sessões e dispositivos: the person's open browser sessions. */
  async listDevices(
    authUserId: string,
    currentSessionId: string | null,
  ): Promise<SessionDevice[]> {
    const sessions = await this.sessions.listActiveWeb(authUserId);
    return sessions.map((session) => ({
      id: session.id,
      ...parseUserAgent(session.userAgent),
      loginMethod: session.loginMethod ?? null,
      ipPrefix: session.ipPrefix ?? null,
      createdAt: session.createdAt,
      lastSeenAt: session.lastSeenAt ?? session.createdAt,
      expiresAt: session.expiresAt,
      current: session.id === currentSessionId,
    }));
  }

  /** Ends another browser session of the person (the current one ends with logout). */
  async revokeDevice(
    authUserId: string,
    sessionId: string,
    currentSessionId: string | null,
  ): Promise<void> {
    if (sessionId === currentSessionId)
      throw new BadRequestException({
        code: 'SESSION_IS_CURRENT',
        message: 'Use logout to end the current session',
      });
    if (!(await this.sessions.revokeOwnWeb(sessionId, authUserId)))
      throw new NotFoundException({
        code: 'SESSION_NOT_FOUND',
        message: 'Session not found',
      });
  }

  /** "Sair de todos os outros dispositivos". */
  async revokeOtherDevices(
    authUserId: string,
    currentSessionId: string,
  ): Promise<number> {
    return this.sessions.revokeAllForUser(
      authUserId,
      'other_sessions_revoked',
      currentSessionId,
    );
  }

  generateCsrfToken(sessionId: string): string {
    return this.csrfService.generateToken(sessionId);
  }

  async switchTenant(
    session: AuthSession,
    tenantId: string,
  ): Promise<AuthSession> {
    // One conditional UPDATE: a session revoked meanwhile (logout, new login) stays revoked.
    const switched = await this.sessions.setActiveTenantIfOpen(
      session.id,
      tenantId,
    );
    const current = switched
      ? await this.sessions.findActiveById(session.id)
      : null;
    if (!current)
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED',
        message: 'Session expired',
      });
    return current;
  }
}
