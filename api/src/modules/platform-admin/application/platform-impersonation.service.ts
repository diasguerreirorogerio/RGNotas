import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { CookieSessionService } from '@/modules/auth/application/cookie-session.service';
import {
  IMPERSONATION_ENDED,
  type ImpersonationEndedEvent,
} from '@/modules/auth/application/impersonation.events';
import { PlatformAdminPolicy } from '@/modules/auth/application/platform-admin.policy';
import { PlatformAccountDeletionRepository } from '../infra/platform-account-deletion.repository';
import { PlatformAdminAuditRepository } from '../infra/platform-admin-audit.repository';
import type { PlatformAdminActor } from '../platform-admin.guard';

/** How long "ver como o cliente" lasts; then the admin is back in their own session. */
export const IMPERSONATION_MINUTES = 30;

const notFound = () =>
  new NotFoundException({
    code: 'RESOURCE_NOT_FOUND',
    message: 'Resource not found',
  });

function errorCode(error: unknown): string {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (typeof body === 'object' && body && 'code' in body)
      return String(body.code);
  }
  return 'INTERNAL_ERROR';
}

/**
 * Admin → Usuários → "Ver como o cliente": the admin opens the customer's dashboard in one of
 * their workspaces, read-only, for 30 minutes, with a reason. Never for a platform admin or a
 * deleted account. The start, the end and every refusal go to the platform audit trail.
 */
@Injectable()
export class PlatformImpersonationService {
  constructor(
    private readonly sessions: CookieSessionService,
    private readonly accounts: PlatformAccountDeletionRepository,
    private readonly policy: PlatformAdminPolicy,
    private readonly audit: PlatformAdminAuditRepository,
  ) {}

  async start(
    actor: PlatformAdminActor,
    authUserId: string,
    tenantId: string,
    reason: string,
  ): Promise<{ sessionToken: string; expiresAt: Date }> {
    try {
      const target = await this.accounts.find(authUserId);
      if (!target) throw notFound();
      if (target.deletedAt)
        throw new ConflictException({
          code: 'ACCOUNT_ALREADY_DELETED',
          message: 'This account was already deleted.',
        });
      if (
        authUserId === actor.authUserId ||
        (await this.policy.resolve(authUserId)).isAdmin
      )
        throw new ConflictException({
          code: 'CANNOT_IMPERSONATE_PLATFORM_ADMIN',
          message: 'A platform admin account cannot be viewed as the customer.',
        });
      if (!(await this.accounts.isActiveMember(authUserId, tenantId)))
        throw notFound();

      const expiresAt = new Date(Date.now() + IMPERSONATION_MINUTES * 60_000);
      const { sessionToken, session } =
        await this.sessions.createImpersonationSession({
          authUserId,
          activeTenantId: tenantId,
          impersonatorUserId: actor.authUserId,
          reason,
          expiresAt,
        });
      await this.record(actor, 'impersonation_started', {
        authUserId,
        tenantId,
        reason,
        success: true,
        payload: { sessionId: session.id, expiresAt: expiresAt.toISOString() },
      });
      return { sessionToken, expiresAt };
    } catch (error) {
      await this.record(actor, 'impersonation_started', {
        authUserId,
        tenantId,
        reason,
        success: false,
        payload: { error: errorCode(error) },
      });
      throw error;
    }
  }

  /** The admin left "ver como o cliente" (sign-out of the customer's session). */
  @OnEvent(IMPERSONATION_ENDED)
  async ended(event: ImpersonationEndedEvent): Promise<void> {
    const { email } = await this.policy.resolve(event.impersonatorUserId);
    await this.record(
      {
        authUserId: event.impersonatorUserId,
        email: email ?? '',
        ipHash: null,
      },
      'impersonation_ended',
      {
        authUserId: event.authUserId,
        tenantId: event.tenantId,
        reason: null,
        success: true,
        payload: { sessionId: event.sessionId },
      },
    );
  }

  private async record(
    actor: PlatformAdminActor,
    action: 'impersonation_started' | 'impersonation_ended',
    input: {
      authUserId: string;
      tenantId: string | null;
      reason: string | null;
      success: boolean;
      payload: Record<string, unknown>;
    },
  ): Promise<void> {
    await this.audit.insert({
      actorUserId: actor.authUserId,
      actorEmail: actor.email,
      action,
      targetUserId: input.authUserId,
      targetTenantId: input.tenantId,
      reason: input.reason,
      payload: input.payload,
      success: input.success,
      ipHash: actor.ipHash,
    });
  }
}
