import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlatformAdminPolicy } from '@/modules/auth/application/platform-admin.policy';
import { authorizationContextChanged } from '@/modules/auth/application/authorization.events';
import { TenantSuspensionService } from '@/modules/auth/infra/tenant-suspension.service';
import { ApplicationEventBus } from '@/shared/events/application-event-bus';
import {
  PlatformAccountDeletionRepository,
  type AccountDeletionResult,
} from '../infra/platform-account-deletion.repository';
import { PlatformAdminAuditRepository } from '../infra/platform-admin-audit.repository';
import type { PlatformAdminActor } from '../platform-admin.guard';

function errorCode(error: unknown): string {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (typeof body === 'object' && body && 'code' in body)
      return String(body.code);
  }
  return 'INTERNAL_ERROR';
}

/**
 * Admin → Usuários → "Excluir conta (LGPD)", at the person's request. The admin types the
 * person's e-mail to confirm. Refused for a platform admin and while a card subscription still
 * renews (cancel it first, so nothing is charged after the account is gone). The audit keeps the
 * reason and what was erased, never the e-mail.
 */
@Injectable()
export class PlatformAccountDeletionService {
  constructor(
    private readonly deletions: PlatformAccountDeletionRepository,
    private readonly policy: PlatformAdminPolicy,
    private readonly suspensions: TenantSuspensionService,
    private readonly events: ApplicationEventBus,
    private readonly audit: PlatformAdminAuditRepository,
  ) {}

  async delete(
    actor: PlatformAdminActor,
    authUserId: string,
    input: { reason: string; confirmEmail: string },
  ): Promise<AccountDeletionResult & { deletedAt: string }> {
    let ownTenant = false;
    try {
      const target = await this.deletions.find(authUserId);
      if (!target)
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Resource not found',
        });
      ownTenant = target.ownTenant !== null;
      if (target.deletedAt) throw alreadyDeleted();
      if (
        input.confirmEmail.trim().toLowerCase() !==
        target.email.trim().toLowerCase()
      )
        throw new BadRequestException({
          code: 'DELETION_CONFIRMATION_MISMATCH',
          message: "Type the person's e-mail to confirm.",
        });
      if ((await this.policy.resolve(authUserId)).isAdmin)
        throw new ConflictException({
          code: 'CANNOT_DELETE_PLATFORM_ADMIN',
          message: 'A platform admin account cannot be deleted here.',
        });
      if (target.ownTenant?.activeSubscription)
        throw new ConflictException({
          code: 'ACTIVE_SUBSCRIPTION',
          message: 'Cancel the card subscription before deleting the account.',
        });

      const now = new Date();
      const result = await this.deletions.erase(authUserId, now);
      if (!result) throw alreadyDeleted();
      await this.suspensions.refresh();
      this.events.publishBestEffort(authorizationContextChanged(authUserId));
      await this.record(actor, authUserId, ownTenant, true, input.reason, {
        ...result,
      });
      return { ...result, deletedAt: now.toISOString() };
    } catch (error) {
      await this.record(actor, authUserId, ownTenant, false, input.reason, {
        error: errorCode(error),
      });
      throw error;
    }
  }

  private async record(
    actor: PlatformAdminActor,
    authUserId: string,
    ownTenant: boolean,
    success: boolean,
    reason: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.insert({
      actorUserId: actor.authUserId,
      actorEmail: actor.email,
      action: 'account_deleted',
      targetUserId: authUserId,
      targetTenantId: ownTenant ? authUserId : null,
      reason,
      payload,
      success,
      ipHash: actor.ipHash,
    });
  }
}

const alreadyDeleted = () =>
  new ConflictException({
    code: 'ACCOUNT_ALREADY_DELETED',
    message: 'This account was already deleted.',
  });
