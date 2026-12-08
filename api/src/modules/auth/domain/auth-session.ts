export type AuthSession = {
  id: string;
  authUserId: string;
  clientId: string;
  refreshTokenHash: string | null;
  kind: 'oauth_refresh' | 'web';
  sessionTokenHash: string | null;
  activeTenantId: string | null;
  revokedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
  /** "Ver como o cliente": the platform admin who opened this read-only session. */
  impersonatorUserId?: string | null;
  impersonationReason?: string | null;
  /** Browser sessions: the device as Settings shows it. */
  userAgent?: string | null;
  /** The IP cut to its network (IPv4 /24, IPv6 /48), never the full address. */
  ipPrefix?: string | null;
  /** How it signed in: `magic-link`, `oauth-google`, `oauth-github`. */
  loginMethod?: string | null;
  lastSeenAt?: Date | null;
};
