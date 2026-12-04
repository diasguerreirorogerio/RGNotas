import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PlatformReadSession } from '../platform-read-session';
import { schemaQualifier } from './schema-qualifier';

export const BROADCAST_SEGMENTS = [
  'all',
  'paying',
  'free',
  'plan_expiring',
] as const;
export type BroadcastSegment = (typeof BROADCAST_SEGMENTS)[number];

/** A send never goes past this many addresses (the preview says when the group is bigger). */
export const BROADCAST_MAX_RECIPIENTS = 10_000;

/**
 * Admin → Comunicação: who gets an e-mail to a group. The administrators (verified e-mail) of the
 * accounts in the segment; suspended accounts are left out. One address once, even with many accounts.
 */
@Injectable()
export class PlatformBroadcastRecipientsReadRepository {
  private readonly t: (table: string) => string;

  constructor(
    private readonly session: PlatformReadSession,
    @InjectDataSource() dataSource: DataSource,
  ) {
    this.t = schemaQualifier(dataSource);
  }

  /** Up to BROADCAST_MAX_RECIPIENTS + 1 addresses, so the caller can tell the group is too big. */
  list(segment: BroadcastSegment, now: Date): Promise<string[]> {
    const t = this.t;
    const paid = `b.paid_until > $1 AND (b.complimentary_since IS NULL OR (b.complimentary_until IS NOT NULL AND b.complimentary_until <= $1))`;
    const condition: Record<BroadcastSegment, string> = {
      // $1 is used by every condition, so PostgreSQL can type it.
      all: '$1::timestamptz IS NOT NULL',
      paying: `${paid} AND coalesce(p.slug, '') <> 'free'`,
      free: `p.slug = 'free'`,
      plan_expiring: `(b.paid_until > $1 AND b.paid_until <= $1::timestamptz + interval '7 days') OR (b.complimentary_until > $1 AND b.complimentary_until <= $1::timestamptz + interval '7 days')`,
    };
    return this.session.run(async (q) => {
      const rows = await q<{ email: string }>(
        `SELECT DISTINCT lower(u.email) AS email
           FROM ${t('auth_users')} u
           JOIN ${t('tenant_memberships')} m ON m.auth_user_id = u.id AND m.role = 'admin' AND m.is_active
           JOIN ${t('tenants')} tn ON tn.id = m.tenant_id AND tn.suspended_at IS NULL
           LEFT JOIN ${t('tenant_billing')} b ON b.tenant_id = m.tenant_id
           LEFT JOIN ${t('plans')} p ON p.id = tn.plan_id
          WHERE u.email_verified_at IS NOT NULL AND (${condition[segment]})
          ORDER BY 1
          LIMIT ${BROADCAST_MAX_RECIPIENTS + 1}`,
        [now],
      );
      return rows.map((row) => row.email);
    });
  }
}
