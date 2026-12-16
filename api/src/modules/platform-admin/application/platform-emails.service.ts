import {
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { runAsPlatformAdminOnTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { TypeOrmTenantRepository } from '@/modules/auth/infra/typeorm-tenant.repository';
import { RenewalInvoiceService } from '@/modules/billing/application/renewal-invoice.service';
import {
  EmailLogStore,
  type EmailLogEntry,
  type EmailLogStatus,
} from '@/modules/email/infra/email-log.store';
import { PlatformAdminAuditRepository } from '../infra/platform-admin-audit.repository';
import type { PlatformAdminActor } from '../platform-admin.guard';

export interface PlatformEmailRow {
  emailId: string;
  kind: string;
  recipient: string;
  subject: string | null;
  status: EmailLogStatus;
  attempts: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

const notFound = () =>
  new NotFoundException({
    code: 'RESOURCE_NOT_FOUND',
    message: 'Resource not found',
  });

const REFUSALS: Record<string, [string, string]> = {
  'not-found': ['RESOURCE_NOT_FOUND', 'Payment not found'],
  'not-plan': [
    'RECEIPT_NOT_AVAILABLE',
    'Only plan payments by Pix have our receipt.',
  ],
  card: [
    'RECEIPT_NOT_AVAILABLE',
    'Card payments get the card processor receipt.',
  ],
  'not-paid': ['RECEIPT_NOT_AVAILABLE', 'The payment is not paid.'],
  'no-period': [
    'RECEIPT_NOT_AVAILABLE',
    'The account has no paid period to put on the receipt.',
  ],
  'no-recipient': [
    'RECEIPT_NO_RECIPIENT',
    'The account has no billing e-mail nor owner e-mail.',
  ],
  'already-sent': ['RECEIPT_NOT_AVAILABLE', 'The receipt is being sent.'],
};

function errorCode(error: unknown): string {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (typeof body === 'object' && body && 'code' in body)
      return String(body.code);
  }
  return 'INTERNAL_ERROR';
}

/** Admin → E-mails and the "Reenviar recibo" of an account's payment. */
@Injectable()
export class PlatformEmailsService {
  private readonly logger = new Logger(PlatformEmailsService.name);

  constructor(
    private readonly log: EmailLogStore,
    private readonly tenants: TypeOrmTenantRepository,
    private readonly receipts: RenewalInvoiceService,
    private readonly audit: PlatformAdminAuditRepository,
  ) {}

  async emails(filter: {
    q?: string;
    status?: EmailLogStatus;
    limit?: number;
  }): Promise<PlatformEmailRow[]> {
    return (await this.log.list(filter)).map(toRow);
  }

  async resendReceipt(
    actor: PlatformAdminActor,
    tenantId: string,
    paymentId: string,
    reason: string,
  ): Promise<{ paymentId: string; sentTo: string[] }> {
    try {
      const sentTo = await runAsPlatformAdminOnTenant(tenantId, async () => {
        if (!(await this.tenants.findById(tenantId))) throw notFound();
        const outcome = await this.receipts.receipt(tenantId, paymentId, {
          force: true,
        });
        if (outcome.result === 'sent') return outcome.to ?? [];
        const [code, message] =
          REFUSALS[
            outcome.result === 'not-paid'
              ? 'not-paid'
              : (outcome.reason ?? 'not-found')
          ];
        if (code === 'RESOURCE_NOT_FOUND') throw notFound();
        throw new ConflictException({ code, message });
      });
      await this.record(actor, tenantId, reason, { paymentId, sentTo });
      return { paymentId, sentTo };
    } catch (error) {
      await this.record(
        actor,
        tenantId,
        reason,
        { paymentId, error: errorCode(error) },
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
        action: 'receipt_resend',
        targetTenantId: tenantId,
        reason,
        payload,
        success,
        ipHash: actor.ipHash,
      });
    } catch (auditError) {
      this.logger.error({
        event: 'platform_admin_receipt_audit_lost',
        actor: actor.email,
        tenantId,
        payload,
        auditError:
          auditError instanceof Error ? auditError.message : String(auditError),
      });
    }
  }
}

function toRow(e: EmailLogEntry): PlatformEmailRow {
  return {
    emailId: e.emailId,
    kind: e.kind,
    recipient: e.recipient,
    subject: e.subject,
    status: e.status,
    attempts: e.attempts,
    error: e.error,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}
