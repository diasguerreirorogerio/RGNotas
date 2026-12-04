export const IMPERSONATION_ENDED = 'auth.impersonation.ended';

/** The platform admin left "ver como o cliente" (Admin → Usuários). */
export type ImpersonationEndedEvent = {
  name: typeof IMPERSONATION_ENDED;
  sessionId: string;
  impersonatorUserId: string;
  authUserId: string;
  tenantId: string | null;
  occurredAt: Date;
};

export function impersonationEnded(
  input: Omit<ImpersonationEndedEvent, 'name' | 'occurredAt'>,
): ImpersonationEndedEvent {
  return { name: IMPERSONATION_ENDED, ...input, occurredAt: new Date() };
}
