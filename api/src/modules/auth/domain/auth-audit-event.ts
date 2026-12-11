export type AuthAuditEventType =
  | 'login'
  | 'login_failed'
  | 'token_issued'
  | 'token_refreshed'
  | 'token_revoked'
  | 'mcp_connection_revoked'
  | 'mfa_enabled'
  | 'mfa_disabled'
  | 'mfa_failed'
  | 'mfa_recovery_used'
  | 'mfa_recovery_codes_regenerated'
  | 'mfa_reset'
  | 'passkey_added'
  | 'passkey_removed';

export type AuthAuditEvent = {
  id: string;
  authUserId: string | null;
  eventType: AuthAuditEventType;
  clientId: string | null;
  sessionId: string | null;
  ipHash: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
};
