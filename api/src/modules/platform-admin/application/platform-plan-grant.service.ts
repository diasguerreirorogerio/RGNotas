import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { runAsPlatformAdminOnTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { TypeOrmTenantRepository } from '@/modules/auth/infra/typeorm-tenant.repository';
import { BillingRepository } from '@/modules/billing/domain/billing.repository';
import {
  hasComplimentaryAccess,
  hasPaidAccess,
} from '@/modules/billing/domain/billing-policy';
import {
  AccountAuditRecorder,
  SYSTEM_ACTOR,
} from '@/modules/account-audit/domain/account-audit';
import { PAID_PLAN_SLUGS } from '@/modules/plans/application/pricing.service';
import { PlatformAdminAuditRepository } from '../infra/platform-admin-audit.repository';
import type { PlanGrantResult } from '../platform-admin.contract';
import type { PlatformAdminActor } from '../platform-admin.guard';

export type PlanGrantInput = {
  planSlug: string;
  reason: string;
  /** End of the grant; null keeps it until it is revoked. */
  until: Date | null;
};

export type PlanRevokeInput = { reason: string };

export type PlanExtendInput = { reason: string; days: number };

const DAY_MS = 86_400_000;

function errorCode(error: unknown): string {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (typeof body === 'object' && body && 'code' in body)
      return String(body.code);
  }
  return 'INTERNAL_ERROR';
}

const notFound = () =>
  new NotFoundException({
    code: 'RESOURCE_NOT_FOUND',
    message: 'Resource not found',
  });

/**
 * Puts an account on a paid plan without a charge (owner, partners), or takes it back to Free.
 * Stripe never overrides the grant while it lasts (BillingService.applySubscription).
 * The reason stays in the platform audit trail; the account history only shows the plan change.
 */
@Injectable()
export class PlatformPlanGrantService {
  private readonly logger = new Logger(PlatformPlanGrantService.name);

  constructor(
    private readonly audit: PlatformAdminAuditRepository,
    private readonly billing: BillingRepository,
    private readonly tenants: TypeOrmTenantRepository,
    @Optional() private readonly accountAudit?: AccountAuditRecorder,
  ) {}

  async grant(
    actor: PlatformAdminActor,
    tenantId: string,
    input: PlanGrantInput,
  ): Promise<PlanGrantResult> {
    const payload = {
      plan: input.planSlug,
      until: input.until?.toISOString() ?? null,
    };
    try {
      if (!(PAID_PLAN_SLUGS as string[]).includes(input.planSlug))
        throw new BadRequestException({
          code: 'PLAN_INVALID',
          message: 'Choose a paid plan',
        });
      if (input.until && input.until.getTime() <= Date.now())
        throw new BadRequestException({
          code: 'PLAN_GRANT_UNTIL_INVALID',
          message: 'The end date must be in the future',
        });
      const result = await runAsPlatformAdminOnTenant(tenantId, async () => {
        if (!(await this.tenants.findById(tenantId))) throw notFound();
        return this.billing.locked(tenantId, async () => {
          const plan = await this.billing.plan(input.planSlug);
          if (!plan?.active)
            throw new BadRequestException({
              code: 'PLAN_INVALID',
              message: 'Choose an active paid plan',
            });
          const { plan: from, billing } = await this.billing.current(tenantId);
          // A live paid subscription would keep charging: it must be cancelled first.
          if (
            billing &&
            hasPaidAccess(billing.stripeStatus, billing.paidUntil) &&
            !hasComplimentaryAccess(
              billing.complimentarySince,
              billing.complimentaryUntil,
            )
          )
            throw new ConflictException({
              code: 'SUBSCRIPTION_ACTIVE',
              message:
                'The account pays a subscription. Cancel it before granting a plan.',
            });
          await this.billing.setPlan(tenantId, plan.id);
          await this.billing.saveBilling(tenantId, {
            complimentarySince: new Date(),
            complimentaryUntil: input.until,
            pendingPlanSlug: null,
            cancelAtPeriodEnd: false,
          });
          return { from: from.slug, to: plan.slug };
        });
      });
      await this.recordSuccess(actor, tenantId, 'plan_grant', input.reason, {
        ...payload,
        from: result.from,
      });
      await this.recordAccountChange(tenantId, result.from, result.to);
      return {
        tenantId,
        plan: result.to,
        until: payload.until,
        complimentary: true,
      };
    } catch (error) {
      await this.recordFailure(
        actor,
        tenantId,
        'plan_grant',
        input.reason,
        payload,
        error,
      );
      throw error;
    }
  }

  async revoke(
    actor: PlatformAdminActor,
    tenantId: string,
    input: PlanRevokeInput,
  ): Promise<PlanGrantResult> {
    try {
      const result = await runAsPlatformAdminOnTenant(tenantId, async () => {
        if (!(await this.tenants.findById(tenantId))) throw notFound();
        return this.billing.locked(tenantId, async () => {
          const { plan: from, billing } = await this.billing.current(tenantId);
          if (!billing?.complimentarySince)
            throw new ConflictException({
              code: 'PLAN_GRANT_NOT_FOUND',
              message: 'The account has no granted plan',
            });
          const free = await this.billing.plan('free');
          if (!free) throw new Error('Free plan not found');
          await this.billing.setPlan(tenantId, free.id);
          await this.billing.saveBilling(tenantId, {
            complimentarySince: null,
            complimentaryUntil: null,
          });
          return { from: from.slug, to: free.slug };
        });
      });
      await this.recordSuccess(
        actor,
        tenantId,
        'plan_grant_revoked',
        input.reason,
        { from: result.from, plan: result.to },
      );
      await this.recordAccountChange(tenantId, result.from, result.to);
      return { tenantId, plan: result.to, until: null, complimentary: false };
    } catch (error) {
      await this.recordFailure(
        actor,
        tenantId,
        'plan_grant_revoked',
        input.reason,
        {},
        error,
      );
      throw error;
    }
  }

  /**
   * Pushes the end of a grant `days` further, counted from today when it already ended (the
   * account gets its plan back). A grant without an end date stays as it is.
   */
  async extend(
    actor: PlatformAdminActor,
    tenantId: string,
    input: PlanExtendInput,
  ): Promise<PlanGrantResult> {
    const payload: Record<string, unknown> = { days: input.days };
    try {
      const result = await runAsPlatformAdminOnTenant(tenantId, async () => {
        if (!(await this.tenants.findById(tenantId))) throw notFound();
        return this.billing.locked(tenantId, async () => {
          const { plan, billing } = await this.billing.current(tenantId);
          if (!billing?.complimentarySince)
            throw new ConflictException({
              code: 'PLAN_GRANT_NOT_FOUND',
              message: 'The account has no granted plan',
            });
          const from = billing.complimentaryUntil;
          if (!from) return { plan: plan.slug, from: null, until: null };
          const base = Math.max(from.getTime(), Date.now());
          const until = new Date(base + input.days * DAY_MS);
          await this.billing.saveBilling(tenantId, {
            complimentaryUntil: until,
          });
          return { plan: plan.slug, from, until };
        });
      });
      payload.plan = result.plan;
      payload.from = result.from?.toISOString() ?? null;
      payload.until = result.until?.toISOString() ?? null;
      await this.recordSuccess(
        actor,
        tenantId,
        'plan_grant_extended',
        input.reason,
        payload,
      );
      return {
        tenantId,
        plan: result.plan,
        until: result.until?.toISOString() ?? null,
        complimentary: true,
      };
    } catch (error) {
      await this.recordFailure(
        actor,
        tenantId,
        'plan_grant_extended',
        input.reason,
        payload,
        error,
      );
      throw error;
    }
  }

  /** The customer sees "Sistema" changed the plan; never the internal reason. */
  private async recordAccountChange(
    tenantId: string,
    from: string,
    to: string,
  ): Promise<void> {
    if (from === to) return;
    await this.accountAudit?.record({
      tenantId,
      action: 'billing.plan_changed',
      target: { type: 'plan', id: to, label: to },
      metadata: { from, to },
      actor: SYSTEM_ACTOR,
    });
  }

  private async recordSuccess(
    actor: PlatformAdminActor,
    tenantId: string,
    action: 'plan_grant' | 'plan_grant_revoked' | 'plan_grant_extended',
    reason: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.audit.insert({
        actorUserId: actor.authUserId,
        actorEmail: actor.email,
        action,
        targetTenantId: tenantId,
        reason,
        payload,
        success: true,
        ipHash: actor.ipHash,
      });
    } catch (auditError) {
      // The plan already changed: losing the audit row must not report a failure.
      this.logger.error({
        event: 'platform_admin_plan_audit_lost',
        actor: actor.email,
        tenantId,
        action,
        payload,
        auditError:
          auditError instanceof Error ? auditError.message : String(auditError),
      });
    }
  }

  private async recordFailure(
    actor: PlatformAdminActor,
    tenantId: string,
    action: 'plan_grant' | 'plan_grant_revoked' | 'plan_grant_extended',
    reason: string,
    payload: Record<string, unknown>,
    error: unknown,
  ): Promise<void> {
    try {
      await this.audit.insert({
        actorUserId: actor.authUserId,
        actorEmail: actor.email,
        action,
        targetTenantId: tenantId,
        reason,
        payload: { ...payload, error: errorCode(error) },
        success: false,
        ipHash: actor.ipHash,
      });
    } catch (auditError) {
      this.logger.error({
        event: 'platform_admin_failure_audit_lost',
        actor: actor.email,
        tenantId,
        action,
        error: errorCode(error),
        auditError:
          auditError instanceof Error ? auditError.message : String(auditError),
      });
    }
  }
}
