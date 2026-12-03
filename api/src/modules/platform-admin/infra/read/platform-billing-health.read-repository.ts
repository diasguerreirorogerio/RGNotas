import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { PlatformBillingHealth } from '../../platform-admin.contract';
import { PlatformReadSession } from '../platform-read-session';
import { schemaQualifier } from './schema-qualifier';

/** Plan grants that end within (or ended in) this many days show up. */
export const GRANT_WINDOW_DAYS = 7;
/** A Pix charge still pending this long after it expired means Woovi's notice did not arrive. */
export const STUCK_PIX_MINUTES = 60;
const LIST_LIMIT = 50;

type Stamp = Date | string;
const iso = (value: Stamp | null): string | null =>
  value === null ? null : new Date(value).toISOString();

/** Admin → Cobrança: are payment notices arriving, and which grants end soon. */
@Injectable()
export class PlatformBillingHealthReadRepository {
  private readonly t: (table: string) => string;

  constructor(
    private readonly session: PlatformReadSession,
    @InjectDataSource() dataSource: DataSource,
  ) {
    this.t = schemaQualifier(dataSource);
  }

  snapshot(now: Date): Promise<PlatformBillingHealth> {
    // Oldest active admin of the tenant, with the e-mail the admin knows the account by.
    const owner = `owner AS (
      SELECT DISTINCT ON (m.tenant_id) m.tenant_id, m.auth_user_id, u.email
      FROM ${this.t('tenant_memberships')} m
      JOIN ${this.t('auth_users')} u ON u.id = m.auth_user_id
      WHERE m.role = 'admin' AND m.is_active = true
      ORDER BY m.tenant_id, m.created_at, m.id
    )`;
    return this.session.run(async (q) => {
      const [stripe] = await q<{
        last_at: Stamp | null;
        day_count: string | number;
      }>(
        `SELECT max(e.received_at) AS last_at,
                count(*) FILTER (WHERE e.received_at >= $1::timestamptz - interval '24 hours') AS day_count
         FROM ${this.t('webhook_events')} e
         WHERE e.provider = 'stripe'`,
        [now],
      );
      const [woovi] = await q<{
        last_paid_at: Stamp | null;
        day_count: string | number;
      }>(
        `SELECT max(p.paid_at) AS last_paid_at,
                count(*) FILTER (WHERE p.paid_at >= $1::timestamptz - interval '24 hours') AS day_count
         FROM ${this.t('payment_intents')} p
         WHERE p.provider = 'woovi'`,
        [now],
      );
      const stuck = await q<{
        tenant_id: string;
        user_id: string;
        email: string | null;
        amount_cents: number;
        expires_at: Stamp;
      }>(
        `WITH ${owner}
         SELECT p.tenant_id, COALESCE(o.auth_user_id, p.tenant_id) AS user_id, o.email,
                p.amount_cents, p.expires_at
         FROM ${this.t('payment_intents')} p
         LEFT JOIN owner o ON o.tenant_id = p.tenant_id
         WHERE p.provider = 'woovi' AND p.status = 'pending'
           AND p.expires_at < $1::timestamptz - interval '${STUCK_PIX_MINUTES} minutes'
           AND p.expires_at >= $1::timestamptz - interval '30 days'
         ORDER BY p.expires_at DESC, p.id
         LIMIT ${LIST_LIMIT}`,
        [now],
      );
      const [pastDue] = await q<{ total: string | number }>(
        `SELECT count(*) AS total FROM ${this.t('tenant_billing')} b
         WHERE b.stripe_status IN ('past_due', 'unpaid')`,
      );
      const grants = await q<{
        tenant_id: string;
        user_id: string;
        email: string | null;
        plan_slug: string | null;
        until: Stamp;
      }>(
        `WITH ${owner}
         SELECT b.tenant_id, COALESCE(o.auth_user_id, b.tenant_id) AS user_id, o.email,
                pl.slug AS plan_slug, b.complimentary_until AS until
         FROM ${this.t('tenant_billing')} b
         JOIN ${this.t('tenants')} tn ON tn.id = b.tenant_id
         LEFT JOIN ${this.t('plans')} pl ON pl.id = tn.plan_id
         LEFT JOIN owner o ON o.tenant_id = b.tenant_id
         WHERE b.complimentary_since IS NOT NULL
           AND b.complimentary_until IS NOT NULL
           AND b.complimentary_until < $1::timestamptz + interval '${GRANT_WINDOW_DAYS} days'
           AND b.complimentary_until >= $1::timestamptz - interval '${GRANT_WINDOW_DAYS} days'
         ORDER BY b.complimentary_until ASC, b.tenant_id
         LIMIT ${LIST_LIMIT}`,
        [now],
      );
      return {
        stripe: {
          lastEventAt: iso(stripe?.last_at ?? null),
          events24h: Number(stripe?.day_count ?? 0),
        },
        woovi: {
          lastPaidAt: iso(woovi?.last_paid_at ?? null),
          paid24h: Number(woovi?.day_count ?? 0),
          stuckCharges: stuck.map((r) => ({
            tenantId: r.tenant_id,
            userId: r.user_id,
            email: r.email,
            amountCents: Number(r.amount_cents),
            expiresAt: iso(r.expires_at)!,
          })),
        },
        pastDueSubscriptions: Number(pastDue?.total ?? 0),
        endingGrants: grants.map((r) => ({
          tenantId: r.tenant_id,
          userId: r.user_id,
          email: r.email,
          plan: r.plan_slug,
          until: iso(r.until)!,
          ended: new Date(r.until).getTime() <= now.getTime(),
        })),
      };
    });
  }
}
