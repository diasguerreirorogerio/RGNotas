import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { PlatformPixKeyPayment } from '../../platform-admin.contract';
import { PlatformReadSession } from '../platform-read-session';
import { schemaQualifier } from './schema-qualifier';

/** Static Pix still waiting shows up for this long; settled ones for a week. */
export const PIX_KEY_REVIEW_DAYS = 45;
const LIMIT = 200;

type Stamp = Date | string;
const iso = (value: Stamp | null): string | null =>
  value === null ? null : new Date(value).toISOString();

/** Admin → Cobrança → Pix na sua conta: static Pix to the admin's key, to confirm or refuse. */
@Injectable()
export class PlatformPixKeyPaymentsReadRepository {
  private readonly t: (table: string) => string;

  constructor(
    private readonly session: PlatformReadSession,
    @InjectDataSource() dataSource: DataSource,
  ) {
    this.t = schemaQualifier(dataSource);
  }

  /** Waiting ones first, then the last week's confirmed or refused. */
  list(now: Date): Promise<PlatformPixKeyPayment[]> {
    return this.session.run(async (q) => {
      const rows = await q<{
        id: string;
        tenant_id: string;
        user_id: string;
        email: string | null;
        kind: 'plan' | 'avulso';
        plan_slug: string | null;
        cycle: 'monthly' | 'annual' | null;
        units: number | null;
        amount_cents: number;
        provider_ref: string;
        status: PlatformPixKeyPayment['status'];
        created_at: Stamp;
        expires_at: Stamp | null;
        paid_at: Stamp | null;
      }>(
        // Oldest active admin of the tenant, with the e-mail the admin knows the account by.
        `WITH owner AS (
           SELECT DISTINCT ON (m.tenant_id) m.tenant_id, m.auth_user_id, u.email
           FROM ${this.t('tenant_memberships')} m
           JOIN ${this.t('auth_users')} u ON u.id = m.auth_user_id
           WHERE m.role = 'admin' AND m.is_active = true
           ORDER BY m.tenant_id, m.created_at, m.id
         )
         SELECT p.id, p.tenant_id, COALESCE(o.auth_user_id, p.tenant_id) AS user_id, o.email,
                p.kind, p.plan_slug, p.cycle, p.units, p.amount_cents, p.provider_ref,
                p.status, p.created_at, p.expires_at, p.paid_at
         FROM ${this.t('payment_intents')} p
         LEFT JOIN owner o ON o.tenant_id = p.tenant_id
         WHERE p.provider = 'pix_key'
           AND ((p.status IN ('pending', 'expired')
                 AND p.created_at >= $1::timestamptz - interval '${PIX_KEY_REVIEW_DAYS} days')
             OR (p.status IN ('paid', 'cancelled')
                 AND p.created_at >= $1::timestamptz - interval '7 days'))
         ORDER BY (p.status IN ('pending', 'expired')) DESC, p.created_at DESC, p.id
         LIMIT ${LIMIT}`,
        [now],
      );
      return rows.map((r) => ({
        id: r.id,
        tenantId: r.tenant_id,
        userId: r.user_id,
        email: r.email,
        kind: r.kind,
        planSlug: r.plan_slug,
        cycle: r.cycle,
        units: r.units === null ? null : Number(r.units),
        amountCents: Number(r.amount_cents),
        txid: r.provider_ref,
        status: r.status,
        createdAt: iso(r.created_at)!,
        expiresAt: iso(r.expires_at),
        paidAt: iso(r.paid_at),
      }));
    });
  }
}
