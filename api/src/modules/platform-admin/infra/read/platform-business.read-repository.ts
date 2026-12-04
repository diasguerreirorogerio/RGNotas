import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { PlatformBusinessMetrics } from '../../platform-admin.contract';
import { PlatformReadSession } from '../platform-read-session';
import { schemaQualifier } from './schema-qualifier';

type Row = Record<string, unknown>;
const num = (v: unknown): number => Number(v ?? 0);
const TZ = `'America/Sao_Paulo'`;
/** Months in the chart, the current one included. */
export const BUSINESS_MONTHS = 12;
/** Signups of the last N days make the funnel's cohort. */
export const FUNNEL_DAYS = 90;
const COUPON_DAYS = 30;
const TOP_COUPONS = 5;

/**
 * Admin → Visão geral: the business numbers. A paying account has a paid period running and no
 * complimentary plan; its monthly value is the last plan payment (annual divided by 12), else the
 * price locked on the account, else the plan's price.
 */
@Injectable()
export class PlatformBusinessReadRepository {
  private readonly t: (table: string) => string;

  constructor(
    private readonly session: PlatformReadSession,
    @InjectDataSource() dataSource: DataSource,
  ) {
    this.t = schemaQualifier(dataSource);
  }

  snapshot(now: Date): Promise<PlatformBusinessMetrics> {
    const t = this.t;
    const monthStart = `(date_trunc('month', $1::timestamptz AT TIME ZONE ${TZ}) AT TIME ZONE ${TZ})`;
    const paidRunning = `b.paid_until > $1 AND (b.complimentary_since IS NULL OR (b.complimentary_until IS NOT NULL AND b.complimentary_until <= $1))`;
    return this.session.run(async (q) => {
      const [subs] = await q<Row>(
        `WITH paying AS (
           SELECT b.tenant_id, b.locked_monthly_cents, p.monthly_price_cents
             FROM ${t('tenant_billing')} b
             JOIN ${t('tenants')} tn ON tn.id = b.tenant_id
             LEFT JOIN ${t('plans')} p ON p.id = tn.plan_id
            WHERE ${paidRunning} AND coalesce(p.slug, '') <> 'free'
         ), last_pay AS (
           SELECT DISTINCT ON (pi.tenant_id) pi.tenant_id,
                  CASE WHEN pi.cycle = 'annual' THEN pi.amount_cents / 12.0 ELSE pi.amount_cents END AS monthly
             FROM ${t('payment_intents')} pi
             JOIN paying USING (tenant_id)
            WHERE pi.kind = 'plan' AND pi.status = 'paid' AND pi.paid_at IS NOT NULL
            ORDER BY pi.tenant_id, pi.paid_at DESC
         )
         SELECT count(*) AS paying,
                coalesce(round(sum(coalesce(lp.monthly, pa.locked_monthly_cents, pa.monthly_price_cents, 0))), 0) AS mrr
           FROM paying pa LEFT JOIN last_pay lp USING (tenant_id)`,
        [now],
      );
      const [churn] = await q<Row>(
        `SELECT
           count(*) FILTER (WHERE b.paid_until >= ${monthStart} AND b.paid_until <= $1
                              AND (b.complimentary_since IS NULL OR (b.complimentary_until IS NOT NULL AND b.complimentary_until <= $1))) AS lapsed,
           count(*) FILTER (WHERE ${paidRunning} AND b.cancel_at_period_end) AS scheduled
           FROM ${t('tenant_billing')} b`,
        [now],
      );
      const admin = (condition: string) =>
        `EXISTS (SELECT 1 FROM ${t('tenant_memberships')} m WHERE m.auth_user_id = u.id AND m.role = 'admin' AND m.is_active AND ${condition})`;
      const company = `SELECT 1 FROM ${t('nfse_companies')} c WHERE c.tenant_id = m.tenant_id AND c.deleted_at IS NULL`;
      const [funnel] = await q<Row>(
        `SELECT count(*) AS signups,
                count(*) FILTER (WHERE ${admin(`EXISTS (${company})`)}) AS company,
                count(*) FILTER (WHERE ${admin(`EXISTS (SELECT 1 FROM ${t('nfse_companies')} c JOIN ${t('nfse_certificates')} k ON k.company_id = c.id
                                    WHERE c.tenant_id = m.tenant_id AND c.deleted_at IS NULL AND k.deleted_at IS NULL)`)}) AS certificate,
                count(*) FILTER (WHERE ${admin(`(EXISTS (SELECT 1 FROM ${t('nfse_invoices')} i WHERE i.tenant_id = m.tenant_id AND i.authorized_at IS NOT NULL)
                                    OR EXISTS (SELECT 1 FROM ${t('nfe_documents')} d WHERE d.tenant_id = m.tenant_id AND d.authorized_at IS NOT NULL))`)}) AS invoice,
                count(*) FILTER (WHERE ${admin(`EXISTS (SELECT 1 FROM ${t('payment_intents')} pi WHERE pi.tenant_id = m.tenant_id AND pi.status = 'paid')`)}) AS paid
           FROM ${t('auth_users')} u
          WHERE u.created_at >= $1::timestamptz - make_interval(days => $2)`,
        [now, FUNNEL_DAYS],
      );
      const [coupons] = await q<Row>(
        `SELECT count(*) AS redemptions, coalesce(sum(discount_cents), 0) AS discount
           FROM ${t('coupon_redemptions')}
          WHERE created_at >= $1::timestamptz - make_interval(days => $2)`,
        [now, COUPON_DAYS],
      );
      const topCoupons = await q<Row>(
        `SELECT c.code, count(*) AS redemptions, coalesce(sum(r.discount_cents), 0) AS discount
           FROM ${t('coupon_redemptions')} r JOIN ${t('coupons')} c ON c.id = r.coupon_id
          WHERE r.created_at >= $1::timestamptz - make_interval(days => $2)
          GROUP BY c.code ORDER BY count(*) DESC, c.code LIMIT ${TOP_COUPONS}`,
        [now, COUPON_DAYS],
      );
      const months = await q<Row>(
        `WITH m AS (
           SELECT generate_series(date_trunc('month', $1::timestamptz AT TIME ZONE ${TZ}) - make_interval(months => $2 - 1),
                                  date_trunc('month', $1::timestamptz AT TIME ZONE ${TZ}), interval '1 month') AS local_start
         ), b AS (
           SELECT local_start, local_start AT TIME ZONE ${TZ} AS starts, (local_start + interval '1 month') AT TIME ZONE ${TZ} AS ends FROM m
         )
         SELECT to_char(b.local_start, 'YYYY-MM') AS month,
                (SELECT count(*) FROM ${t('auth_users')} u WHERE u.created_at >= b.starts AND u.created_at < b.ends) AS signups,
                (SELECT coalesce(sum(amount_cents), 0) FROM ${t('payment_intents')} pi
                  WHERE pi.status = 'paid' AND pi.paid_at >= b.starts AND pi.paid_at < b.ends) AS revenue,
                (SELECT count(*) FROM ${t('nfse_invoices')} i WHERE i.environment = 'live' AND i.authorized_at >= b.starts AND i.authorized_at < b.ends)
                + (SELECT count(*) FROM ${t('nfe_documents')} d WHERE d.environment = 'live' AND d.authorized_at >= b.starts AND d.authorized_at < b.ends) AS invoices
           FROM b ORDER BY b.local_start`,
        [now, BUSINESS_MONTHS],
      );

      const paying = num(subs?.paying);
      const mrrCents = num(subs?.mrr);
      return {
        subscriptions: {
          mrrCents,
          paying,
          averageTicketCents:
            paying === 0 ? null : Math.round(mrrCents / paying),
          lapsedThisMonth: num(churn?.lapsed),
          cancellingAtPeriodEnd: num(churn?.scheduled),
        },
        funnel: {
          days: FUNNEL_DAYS,
          signups: num(funnel?.signups),
          withCompany: num(funnel?.company),
          withCertificate: num(funnel?.certificate),
          withInvoice: num(funnel?.invoice),
          paid: num(funnel?.paid),
        },
        coupons: {
          days: COUPON_DAYS,
          redemptions: num(coupons?.redemptions),
          discountCents: num(coupons?.discount),
          top: topCoupons.map((r) => ({
            code: String(r.code),
            redemptions: num(r.redemptions),
            discountCents: num(r.discount),
          })),
        },
        months: months.map((r) => ({
          month: String(r.month),
          signups: num(r.signups),
          revenueCents: num(r.revenue),
          liveInvoices: num(r.invoices),
        })),
      };
    });
  }
}
