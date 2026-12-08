import { AuthSession } from './auth-session';

export abstract class IAuthSessionRepository {
  abstract rotateRefreshToken(
    id: string,
    tenantId: string,
    authUserId: string,
    clientId: string,
    previousHash: string,
    nextHash: string,
    now?: Date,
    nextExpiresAt?: Date,
  ): Promise<boolean>;
  abstract revokeOAuthSession(
    id: string,
    tenantId: string,
    authUserId: string,
    clientId: string,
  ): Promise<void>;
  abstract revokeTenantSession(
    id: string,
    tenantId: string,
    authUserId: string,
  ): Promise<void>;
  abstract findById(id: string): Promise<AuthSession | null>;
  abstract findActiveById(id: string, now?: Date): Promise<AuthSession | null>;
  abstract findActiveByRefreshTokenHash(
    refreshTokenHash: string,
    now?: Date,
  ): Promise<AuthSession | null>;
  abstract findActiveBySessionTokenHash(
    hash: string,
    now?: Date,
  ): Promise<AuthSession | null>;
  abstract revokeAllForUser(
    authUserId: string,
    reason: string,
    exceptSessionId?: string,
  ): Promise<number>;
  /** Ends a browser session. A single conditional UPDATE: it never rewrites other columns. */
  abstract revokeById(id: string): Promise<void>;
  /**
   * Changes the active tenant of a browser session that is still open. One conditional
   * UPDATE (`revoked_at IS NULL`), so a session revoked meanwhile is never reopened.
   * Returns false when the session was no longer open.
   */
  abstract setActiveTenantIfOpen(
    id: string,
    tenantId: string,
  ): Promise<boolean>;
  /** Ends every MCP connection (and its session) a member holds in a tenant. */
  abstract revokeMcpAccess(authUserId: string, tenantId: string): Promise<void>;
  /** The person's own open browser sessions ("ver como o cliente" left out), most recently used first. */
  abstract listActiveWeb(
    authUserId: string,
    now?: Date,
  ): Promise<AuthSession[]>;
  /** Ends one browser session of this person. False when it was not theirs or already ended. */
  abstract revokeOwnWeb(id: string, authUserId: string): Promise<boolean>;
  /** Keeps the `keep` most recent open browser sessions of the person and ends the others. */
  abstract trimActiveWeb(authUserId: string, keep: number): Promise<number>;
  /** Records that the session was used, at most once per `everyMs` (one conditional UPDATE). */
  abstract touch(id: string, now: Date, everyMs: number): Promise<void>;
  /** User agents of the person's browser sessions created since `since` (open or not), but `excludeId`. */
  abstract recentWebUserAgents(
    authUserId: string,
    since: Date,
    excludeId: string,
  ): Promise<Array<string | null>>;
  abstract save(session: AuthSession): Promise<AuthSession>;
  abstract update(session: AuthSession): Promise<AuthSession>;
}
