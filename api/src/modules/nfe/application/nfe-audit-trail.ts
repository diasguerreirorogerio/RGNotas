import { Injectable, Optional } from '@nestjs/common';
import {
  AccountAuditRecorder,
  type AccountAuditInput,
} from '@/modules/account-audit/domain/account-audit';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import { recordSafely } from '@/shared/audit/record-safely';

type Call = { tenantId: string; environment: ExecutionEnvironment };
type Doc = {
  id: string;
  model: number;
  number?: number | null;
  series?: number | null;
};

/** "NF-e nº 12 série 1", or just "NFC-e" before the number is known. */
export function nfeAuditLabel(doc: Omit<Doc, 'id'>): string {
  const kind = doc.model === 65 ? 'NFC-e' : 'NF-e';
  if (doc.number == null) return kind;
  return `${kind} nº ${doc.number}${doc.series != null ? ` série ${doc.series}` : ''}`;
}

/**
 * The account audit trail of NF-e and NFC-e (model 55 and 65): issued, cancelled, correction
 * letter, voided numbers and e-mail resent. Recorded after the action; never breaks it.
 */
@Injectable()
export class NfeAuditTrail {
  constructor(@Optional() private readonly audit?: AccountAuditRecorder) {}

  async issued(
    call: Call,
    doc: { id: string; model: number },
    recipient?: string | null,
  ) {
    await this.record(call, 'invoice.issued', {
      id: doc.id,
      label: recipient?.trim() || nfeAuditLabel({ model: doc.model }),
      metadata: { type: doc.model === 65 ? 'nfce' : 'nfe' },
    });
  }

  async cancelled(call: Call, doc: Doc) {
    await this.record(call, 'invoice.cancelled', this.target(doc));
  }

  async corrected(call: Call, doc: Doc, sequence?: number | null) {
    await this.record(call, 'invoice.corrected', {
      ...this.target(doc),
      metadata: { type: 'nfe', sequence: sequence ?? null },
    });
  }

  async emailResent(call: Call, doc: Doc) {
    await this.record(call, 'invoice.email_resent', this.target(doc));
  }

  async numbersVoided(
    call: Call,
    range: {
      companyId: string;
      model: number;
      series: number;
      start: number;
      end: number;
    },
  ) {
    if (!this.audit) return;
    await recordSafely(this.audit, {
      tenantId: call.tenantId,
      environment: call.environment,
      action: 'invoice.numbers_voided',
      target: { type: 'company', id: range.companyId },
      metadata: {
        model: range.model,
        series: range.series,
        start: range.start,
        end: range.end,
      },
    });
  }

  private target(doc: Doc) {
    return {
      id: doc.id,
      label: nfeAuditLabel(doc),
      metadata: { type: doc.model === 65 ? 'nfce' : 'nfe' },
    };
  }

  private async record(
    call: Call,
    action: AccountAuditInput['action'],
    target: { id: string; label: string; metadata: Record<string, unknown> },
  ) {
    if (!this.audit) return;
    await recordSafely(this.audit, {
      tenantId: call.tenantId,
      environment: call.environment,
      action,
      target: { type: 'invoice', id: target.id, label: target.label },
      metadata: target.metadata,
    });
  }
}
