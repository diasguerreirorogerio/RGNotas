import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { NfeLiveRelease } from '@/modules/fiscal-core/domain/ports/nfe-live-release.port';
import { TenantSuspensionService } from '@/modules/auth/infra/tenant-suspension.service';
import { PlatformAdminAuditRepository } from '../infra/platform-admin-audit.repository';
import type { PlatformAdminActor } from '../platform-admin.guard';
import type { PlatformAccountNote } from '../platform-admin.contract';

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
 * Admin → Usuários: suspend or reactivate an account, and keep internal notes about it. Every
 * action, and every failed attempt, goes to the platform audit trail; the notes live there too.
 */
@Injectable()
export class PlatformAccountService {
  constructor(
    private readonly suspensions: TenantSuspensionService,
    private readonly audit: PlatformAdminAuditRepository,
    @Optional() private readonly nfeLive?: NfeLiveRelease,
  ) {}

  /**
   * Turns NF-e and NFC-e production on or off for the account. It only counts while the platform
   * switch `NFE_PRODUCTION_ENABLED` is on too; turning it on keeps the first date.
   */
  async setNfeLive(
    actor: PlatformAdminActor,
    tenantId: string,
    enabled: boolean,
    reason: string,
  ): Promise<{ nfeLiveEnabledAt: string | null }> {
    const action = enabled ? 'nfe_live_released' : 'nfe_live_revoked';
    try {
      if (!this.nfeLive || !(await this.nfeLive.set(tenantId, enabled)))
        throw notFound();
      const since = await this.nfeLive.releasedAt(tenantId);
      await this.record(actor, action, tenantId, true, reason);
      return { nfeLiveEnabledAt: since ? since.toISOString() : null };
    } catch (error) {
      await this.record(actor, action, tenantId, false, reason, {
        error: errorCode(error),
      });
      throw error;
    }
  }

  async suspend(
    actor: PlatformAdminActor,
    tenantId: string,
    reason: string,
  ): Promise<{ suspendedAt: string; reason: string | null }> {
    try {
      if (!(await this.suspensions.suspend(tenantId, reason))) throw notFound();
      const now = await this.suspensions.find(tenantId);
      await this.record(actor, 'account_suspended', tenantId, true, reason);
      return {
        suspendedAt: (now?.since ?? new Date()).toISOString(),
        reason: now?.reason ?? reason,
      };
    } catch (error) {
      await this.record(actor, 'account_suspended', tenantId, false, reason, {
        error: errorCode(error),
      });
      throw error;
    }
  }

  async reactivate(
    actor: PlatformAdminActor,
    tenantId: string,
    reason: string,
  ): Promise<{ suspendedAt: null }> {
    try {
      if (!(await this.suspensions.reactivate(tenantId))) {
        if (!(await this.suspensions.exists(tenantId))) throw notFound();
        throw new ConflictException({
          code: 'ACCOUNT_ALREADY_DELETED',
          message: 'This account was deleted and cannot be reactivated.',
        });
      }
      await this.record(actor, 'account_reactivated', tenantId, true, reason);
      return { suspendedAt: null };
    } catch (error) {
      await this.record(actor, 'account_reactivated', tenantId, false, reason, {
        error: errorCode(error),
      });
      throw error;
    }
  }

  async addNote(
    actor: PlatformAdminActor,
    tenantId: string,
    body: string,
  ): Promise<PlatformAccountNote> {
    if (!(await this.suspensions.exists(tenantId))) throw notFound();
    const event = await this.audit.insert({
      actorUserId: actor.authUserId,
      actorEmail: actor.email,
      action: 'account_note',
      targetTenantId: tenantId,
      reason: body,
      success: true,
      ipHash: actor.ipHash,
    });
    return {
      id: event.id,
      authorEmail: event.actorEmail,
      body,
      createdAt: event.createdAt.toISOString(),
    };
  }

  private async record(
    actor: PlatformAdminActor,
    action:
      | 'account_suspended'
      | 'account_reactivated'
      | 'nfe_live_released'
      | 'nfe_live_revoked',
    tenantId: string,
    success: boolean,
    reason: string,
    payload: Record<string, unknown> = {},
  ): Promise<void> {
    await this.audit.insert({
      actorUserId: actor.authUserId,
      actorEmail: actor.email,
      action,
      targetTenantId: tenantId,
      reason,
      payload,
      success,
      ipHash: actor.ipHash,
    });
  }
}
