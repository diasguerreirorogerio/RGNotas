import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PlatformReadSession } from '../platform-read-session';
import { schemaQualifier } from './schema-qualifier';

/** Unpaid plans older than this are left out: they were never suspended and need a decision by hand. */
export const NONPAYMENT_LOOKBACK_DAYS = 180;
export const NONPAYMENT_LIST_LIMIT = 200;

type Stamp = Date | string;

export type NonpaymentRow = {
  tenantId: string;
  userId: string;
  email: string | null;
  plan: string | null;
  planName: string | null;
  paidUntil: Date | null;
  holdUntil: string | null;
  suspendedAt: Date | null;
  suspendedForNonpayment: boolean;
};

/**
 * Admin → Inadimplência: paid plans whose period ended without a payment (not cancelled, not a
 * plan the platform admin granted) and accounts suspended for nonpayment, oldest bill first.
 */
@Injectable()
export class PlatformNonpaymentReadRepository {
  private readonly t: (table: string) => string;

  constructor(
    private readonly session: PlatformReadSession,
    @InjectDataSource() dataSource: DataSource,
  ) {
    this.t = schemaQualifier(dataSource);
  }

  list(now: Date): Promise<{ rows: NonpaymentRow[]; truncated: boolean }> {
    return this.session.run(async (q) => {
      const rows = await q<{
        tenant_id: string;
        user_id: string;
        email: string | null;
        plan_slug: string | null;
        plan_name: string | null;
        paid_until: Stamp | null;
        hold_until: string | null;
        suspended_at: Stamp | null;
        suspension_kind: string | null;
      }>(
        `WITH owner AS (
           SELECT DISTINCT ON (m.tenant_id) m.tenant_id, m.auth_user_id, u.email
           FROM ${this.t('tenant_memberships')} m
           JOIN ${this.t('auth_users')} u ON u.id = m.auth_user_id
           WHERE m.role = 'admin' AND m.is_active = true
           ORDER BY m.tenant_id, m.created_at, m.id
         )
         SELECT tn.id AS tenant_id, COALESCE(o.auth_user_id, tn.id) AS user_id, o.email,
                pl.slug AS plan_slug, pl.name AS plan_name, b.paid_until,
                to_char(b.nonpayment_hold_until, 'YYYY-MM-DD') AS hold_until,
                tn.suspended_at, tn.suspension_kind
         FROM ${this.t('tenants')} tn
         LEFT JOIN ${this.t('tenant_billing')} b ON b.tenant_id = tn.id
         LEFT JOIN ${this.t('plans')} pl ON pl.id = tn.plan_id
         LEFT JOIN owner o ON o.tenant_id = tn.id
         WHERE tn.deleted_at IS NULL
           AND (
             tn.suspension_kind = 'nonpayment'
             OR (
               b.paid_until < $1::timestamptz
               AND b.paid_until >= $1::timestamptz - make_interval(days => $2::int)
               AND b.stripe_status IN ('active', 'past_due')
               AND b.cancel_at_period_end = false
               AND COALESCE(pl.slug, 'free') NOT IN ('free', 'self-hosted')
               AND NOT (
                 b.complimentary_since IS NOT NULL
                 AND (b.complimentary_until IS NULL OR b.complimentary_until > $1::timestamptz)
               )
             )
           )
         ORDER BY b.paid_until ASC NULLS LAST, tn.id
         LIMIT $3::int`,
        [now, NONPAYMENT_LOOKBACK_DAYS, NONPAYMENT_LIST_LIMIT + 1],
      );
      const truncated = rows.length > NONPAYMENT_LIST_LIMIT;
      return {
        truncated,
        rows: rows.slice(0, NONPAYMENT_LIST_LIMIT).map((r) => ({
          tenantId: r.tenant_id,
          userId: r.user_id,
          email: r.email,
          plan: r.plan_slug,
          planName: r.plan_name,
          paidUntil: r.paid_until === null ? null : new Date(r.paid_until),
          holdUntil: r.hold_until,
          suspendedAt:
            r.suspended_at === null ? null : new Date(r.suspended_at),
          suspendedForNonpayment: r.suspension_kind === 'nonpayment',
        })),
      };
    });
  }
}
