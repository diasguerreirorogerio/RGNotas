import {
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { runAsPlatformAdminOnTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { TypeOrmTenantRepository } from '@/modules/auth/infra/typeorm-tenant.repository';
import { NonpaymentService } from '@/modules/billing/application/nonpayment.service';
import { RenewalInvoiceService } from '@/modules/billing/application/renewal-invoice.service';
import {
  activeHold,
  addDays,
  daysBetween,
  nonpaymentStage,
  nonpaymentSuspendDay,
} from '@/modules/billing/domain/nonpayment';
import { brtDay } from '@/modules/billing/domain/renewal-invoice';
import { PaymentSettingsService } from '@/modules/payment-settings/application/payment-settings.service';
import { PlatformAdminAuditRepository } from '../infra/platform-admin-audit.repository';
import {
  PlatformNonpaymentReadRepository,
  type NonpaymentRow,
} from '../infra/read/platform-nonpayment.read-repository';
import type {
  PlatformNonpayment,
  PlatformNonpaymentAccount,
  PlatformNonpaymentHoldResult,
  PlatformNonpaymentResendResult,
  PlatformNonpaymentStage,
} from '../platform-admin.contract';
import type { PlatformAdminActor } from '../platform-admin.guard';

type Action = 'nonpayment_hold' | 'nonpayment_resend';

const notFound = () =>
  new NotFoundException({
    code: 'RESOURCE_NOT_FOUND',
    message: 'Resource not found',
  });

const RESEND_REFUSALS = {
  off: ['NONPAYMENT_SUSPENSION_OFF', 'The automatic suspension is turned off'],
  'nothing-due': ['NONPAYMENT_NOTHING_DUE', 'The account owes nothing now'],
  'no-recipient': ['NONPAYMENT_NO_RECIPIENT', 'The account has no e-mail'],
  'recently-sent': [
    'NONPAYMENT_RECENTLY_SENT',
    'A notice was sent to this account in the last hour',
  ],
} as const;

function errorCode(error: unknown): string {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (typeof body === 'object' && body && 'code' in body)
      return String(body.code);
  }
  return 'INTERNAL_ERROR';
}

/**
 * Admin → Inadimplência: who is behind on the plan and when the suspension comes; the platform
 * admin can give more days (lifting a suspension for nonpayment) or send the notice again.
 * Both actions stay in the platform audit trail with the reason.
 */
@Injectable()
export class PlatformNonpaymentService {
  private readonly logger = new Logger(PlatformNonpaymentService.name);

  constructor(
    private readonly read: PlatformNonpaymentReadRepository,
    private readonly settings: PaymentSettingsService,
    private readonly invoices: RenewalInvoiceService,
    private readonly nonpayment: NonpaymentService,
    private readonly tenants: TypeOrmTenantRepository,
    private readonly audit: PlatformAdminAuditRepository,
  ) {}

  async list(now = new Date()): Promise<PlatformNonpayment> {
    const config = this.settings.renewalNoticeConfig();
    const { rows, truncated } = await this.read.list(now);
    const accounts: PlatformNonpaymentAccount[] = [];
    for (const row of rows)
      accounts.push(
        await this.account(row, now, config.graceDays, config.suspendDays),
      );
    return {
      graceDays: config.graceDays,
      suspendDays: config.suspendDays,
      accounts,
      totalAmountCents: accounts.reduce(
        (sum, a) => sum + (a.amountCents ?? 0),
        0,
      ),
      truncated,
    };
  }

  async hold(
    actor: PlatformAdminActor,
    tenantId: string,
    input: { days: number; reason: string },
  ): Promise<PlatformNonpaymentHoldResult> {
    const payload: Record<string, unknown> = { days: input.days };
    try {
      const result = await runAsPlatformAdminOnTenant(tenantId, async () => {
        if (!(await this.tenants.findById(tenantId))) throw notFound();
        return this.nonpayment.hold(tenantId, input.days);
      });
      await this.record(actor, tenantId, 'nonpayment_hold', input.reason, {
        ...payload,
        ...result,
      });
      return { tenantId, ...result };
    } catch (error) {
      await this.record(
        actor,
        tenantId,
        'nonpayment_hold',
        input.reason,
        {
          ...payload,
          error: errorCode(error),
        },
        false,
      );
      throw error;
    }
  }

  async resend(
    actor: PlatformAdminActor,
    tenantId: string,
    input: { reason: string },
  ): Promise<PlatformNonpaymentResendResult> {
    try {
      await runAsPlatformAdminOnTenant(tenantId, async () => {
        if (!(await this.tenants.findById(tenantId))) throw notFound();
        const result = await this.nonpayment.resend(tenantId);
        if (result !== 'sent') {
          const [code, message] = RESEND_REFUSALS[result];
          throw new ConflictException({ code, message });
        }
      });
      await this.record(actor, tenantId, 'nonpayment_resend', input.reason, {});
      return { tenantId, sent: true };
    } catch (error) {
      await this.record(
        actor,
        tenantId,
        'nonpayment_resend',
        input.reason,
        {
          error: errorCode(error),
        },
        false,
      );
      throw error;
    }
  }

  private async account(
    row: NonpaymentRow,
    now: Date,
    graceDays: number,
    suspendDays: number,
  ): Promise<PlatformNonpaymentAccount> {
    const today = brtDay(now);
    const dueDay = row.paidUntil ? brtDay(row.paidUntil) : null;
    let stage: PlatformNonpaymentStage = 'overdue';
    let suspendDate: string | null = null;
    if (row.suspendedForNonpayment) stage = 'suspended';
    else if (dueDay) {
      const hold = activeHold(dueDay, row.holdUntil);
      const planned =
        suspendDays > 0
          ? nonpaymentSuspendDay({
              dueDay,
              graceDays,
              suspendDays,
              holdDay: row.holdUntil,
            })
          : null;
      const step = nonpaymentStage({
        dueDay,
        today,
        graceDays,
        suspendDays,
        holdDay: row.holdUntil,
      });
      if (today < addDays(dueDay, graceDays)) {
        stage = 'grace';
        suspendDate = planned;
      } else if (hold && today < hold) {
        stage = 'on_hold';
        suspendDate = planned;
      } else if (step) {
        stage = step.kind === 'paused' ? 'paused' : 'warning';
        suspendDate = step.suspendDay;
      }
    }
    return {
      tenantId: row.tenantId,
      userId: row.userId,
      email: row.email,
      plan: row.plan,
      planName: row.planName,
      paidUntil: row.paidUntil?.toISOString() ?? null,
      daysLate: dueDay ? Math.max(0, daysBetween(dueDay, today)) : 0,
      stage,
      suspendDate,
      suspendedAt: row.suspendedAt?.toISOString() ?? null,
      holdUntil: row.holdUntil,
      amountCents: await this.amount(row.tenantId, now),
    };
  }

  /** The renewal amount; an account without a bill to pay (or one that fails to load) shows none. */
  private async amount(tenantId: string, now: Date): Promise<number | null> {
    try {
      const context = await runAsPlatformAdminOnTenant(tenantId, () =>
        this.invoices.context(tenantId, now),
      );
      return context?.amountCents ?? null;
    } catch (error) {
      this.logger.warn({
        event: 'platform_nonpayment_amount_failed',
        tenantId,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  private async record(
    actor: PlatformAdminActor,
    tenantId: string,
    action: Action,
    reason: string,
    payload: Record<string, unknown>,
    success = true,
  ): Promise<void> {
    try {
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
    } catch (auditError) {
      // The action already happened (or already failed): losing the audit row must not change that.
      this.logger.error({
        event: 'platform_admin_nonpayment_audit_lost',
        actor: actor.email,
        tenantId,
        action,
        payload,
        auditError:
          auditError instanceof Error ? auditError.message : String(auditError),
      });
    }
  }
}
