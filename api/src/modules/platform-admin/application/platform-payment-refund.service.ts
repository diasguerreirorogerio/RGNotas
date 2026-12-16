import {
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { runAsPlatformAdminOnTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { TypeOrmTenantRepository } from '@/modules/auth/infra/typeorm-tenant.repository';
import {
  PixRefundService,
  type PixRefundResult,
} from '@/modules/billing/application/pix-refund.service';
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

/** Admin → Contas → Pagamentos → "Devolver": the Pix goes back to the buyer, with the reason audited. */
@Injectable()
export class PlatformPaymentRefundService {
  private readonly logger = new Logger(PlatformPaymentRefundService.name);

  constructor(
    private readonly tenants: TypeOrmTenantRepository,
    private readonly refunds: PixRefundService,
    private readonly audit: PlatformAdminAuditRepository,
  ) {}

  async refund(
    actor: PlatformAdminActor,
    tenantId: string,
    paymentId: string,
    input: { reason: string; endPlan: boolean },
  ): Promise<PixRefundResult> {
    try {
      const result = await runAsPlatformAdminOnTenant(tenantId, async () => {
        if (!(await this.tenants.findById(tenantId)))
          throw new NotFoundException({
            code: 'RESOURCE_NOT_FOUND',
            message: 'Resource not found',
          });
        return this.refunds.refund(tenantId, paymentId, {
          endPlan: input.endPlan,
        });
      });
      await this.record(actor, tenantId, input.reason, {
        paymentId,
        provider: result.provider,
        amountCents: result.amountCents,
        refund: result.refund,
        unitsRevoked: result.unitsRevoked,
        unitsUnrecovered: result.unitsUnrecovered,
        planEnded: result.planEnded,
        contractCancelled: result.contractCancelled,
      });
      return result;
    } catch (error) {
      await this.record(
        actor,
        tenantId,
        input.reason,
        { paymentId, endPlan: input.endPlan, error: errorCode(error) },
        false,
      );
      throw error;
    }
  }

  private async record(
    actor: PlatformAdminActor,
    tenantId: string,
    reason: string,
    payload: Record<string, unknown>,
    success = true,
  ): Promise<void> {
    try {
      await this.audit.insert({
        actorUserId: actor.authUserId,
        actorEmail: actor.email,
        action: 'payment_refunded',
        targetTenantId: tenantId,
        reason,
        payload,
        success,
        ipHash: actor.ipHash,
      });
    } catch (auditError) {
      this.logger.error({
        event: 'platform_admin_refund_audit_lost',
        actor: actor.email,
        tenantId,
        payload,
        auditError:
          auditError instanceof Error ? auditError.message : String(auditError),
      });
    }
  }
}
