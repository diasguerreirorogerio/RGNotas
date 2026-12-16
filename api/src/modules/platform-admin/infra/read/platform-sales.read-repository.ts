import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type {
  PlatformSalesPayment,
  PlatformSalesRange,
  PlatformSalesReport,
} from '../../platform-admin.contract';
import { PlatformReadSession } from '../platform-read-session';
import { schemaQualifier } from './schema-qualifier';

type Row = Record<string, unknown>;
const num = (v: unknown): number => Number(v ?? 0);
const str = (v: unknown): string | null =>
  typeof v === 'string' ? v : v == null ? null : JSON.stringify(v);
const TZ = `'America/Sao_Paulo'`;
/** Statuses that were a sale: a refund or dispute later does not undo the sale, it is shown apart. */
const SOLD = `('paid', 'refunded', 'disputed')`;
/** The CSV has one line per payment; past this the admin narrows the period. */
export const SALES_PAYMENTS_LIMIT = 10_000;

/**
 * Admin → Vendas: what was paid in a period (plans and avulso notes), by day or month, by plan, by
 * payment provider and by coupon. A sale is a payment with `paid_at` in the period whose status is
 * paid, refunded or disputed; the refunded and disputed amounts are also shown on their own.
 */
@Injectable()
export class PlatformSalesReadRepository {
  private readonly t: (table: string) => string;

  constructor(
    private readonly session: PlatformReadSession,
    @InjectDataSource() dataSource: DataSource,
  ) {
    this.t = schemaQualifier(dataSource);
  }

  private where(): string {
    return `pi.status IN ${SOLD} AND pi.kind IN ('plan', 'avulso') AND pi.paid_at IS NOT NULL
      AND pi.paid_at >= ($1::date::timestamp AT TIME ZONE ${TZ})
      AND pi.paid_at < (($2::date + 1)::timestamp AT TIME ZONE ${TZ})`;
  }

  /** The report of the period; the chart only has the periods that sold (the service fills the rest). */
  snapshot(range: PlatformSalesRange): Promise<PlatformSalesReport> {
    const t = this.t;
    const where = this.where();
    const unit = range.group === 'month' ? 'month' : 'day';
    const format = range.group === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD';
    const args = [range.from, range.to];
    return this.session.run(async (q) => {
      const [totals] = await q<Row>(
        `SELECT count(*) AS count,
                coalesce(sum(pi.amount_cents), 0) AS amount,
                coalesce(sum(pi.discount_cents), 0) AS discount,
                count(*) FILTER (WHERE pi.status <> 'paid') AS reversed_count,
                coalesce(sum(pi.amount_cents) FILTER (WHERE pi.status <> 'paid'), 0) AS reversed_amount,
                count(DISTINCT pi.tenant_id) AS accounts
           FROM ${t('payment_intents')} pi WHERE ${where}`,
        args,
      );
      const series = await q<Row>(
        `SELECT to_char(date_trunc('${unit}', pi.paid_at AT TIME ZONE ${TZ}), '${format}') AS period,
                count(*) AS count, sum(pi.amount_cents) AS amount
           FROM ${t('payment_intents')} pi WHERE ${where}
          GROUP BY 1 ORDER BY 1`,
        args,
      );
      const byPlan = await q<Row>(
        `SELECT pi.kind, CASE WHEN pi.kind = 'plan' THEN pi.plan_slug END AS plan_slug,
                CASE WHEN pi.kind = 'plan' THEN pi.cycle END AS cycle,
                max(pl.name) AS plan_name, count(*) AS count, sum(pi.amount_cents) AS amount,
                coalesce(sum(pi.units), 0) AS units
           FROM ${t('payment_intents')} pi
           LEFT JOIN ${t('plans')} pl ON pl.slug = pi.plan_slug
          WHERE ${where}
          GROUP BY 1, 2, 3 ORDER BY amount DESC, count DESC`,
        args,
      );
      const byProvider = await q<Row>(
        `SELECT pi.provider, count(*) AS count, sum(pi.amount_cents) AS amount
           FROM ${t('payment_intents')} pi WHERE ${where}
          GROUP BY 1 ORDER BY amount DESC, count DESC`,
        args,
      );
      const byCoupon = await q<Row>(
        `SELECT c.code, count(*) AS count, sum(pi.amount_cents) AS amount,
                coalesce(sum(pi.discount_cents), 0) AS discount
           FROM ${t('payment_intents')} pi JOIN ${t('coupons')} c ON c.id = pi.coupon_id
          WHERE ${where}
          GROUP BY 1 ORDER BY count DESC, discount DESC`,
        args,
      );
      return {
        from: range.from,
        to: range.to,
        group: range.group,
        totals: {
          count: num(totals?.count),
          amountCents: num(totals?.amount),
          discountCents: num(totals?.discount),
          reversedCount: num(totals?.reversed_count),
          reversedCents: num(totals?.reversed_amount),
          accounts: num(totals?.accounts),
        },
        series: series.map((r) => ({
          period: String(r.period),
          count: num(r.count),
          amountCents: num(r.amount),
        })),
        byPlan: byPlan.map((r) => ({
          kind: r.kind === 'avulso' ? ('avulso' as const) : ('plan' as const),
          planSlug: str(r.plan_slug),
          planName: str(r.plan_name),
          cycle: str(r.cycle),
          count: num(r.count),
          units: num(r.units),
          amountCents: num(r.amount),
        })),
        byProvider: byProvider.map((r) => ({
          provider: String(r.provider),
          count: num(r.count),
          amountCents: num(r.amount),
        })),
        byCoupon: byCoupon.map((r) => ({
          code: String(r.code),
          count: num(r.count),
          amountCents: num(r.amount),
          discountCents: num(r.discount),
        })),
      };
    });
  }

  /** One line per sale of the period, newest first, for the CSV. */
  list(
    range: Pick<PlatformSalesRange, 'from' | 'to'>,
  ): Promise<PlatformSalesPayment[]> {
    const t = this.t;
    return this.session.run(async (q) => {
      const rows = await q<Row>(
        `WITH owner AS (
           SELECT DISTINCT ON (m.tenant_id) m.tenant_id, u.email
             FROM ${t('tenant_memberships')} m
             JOIN ${t('auth_users')} u ON u.id = m.auth_user_id
            WHERE m.role = 'admin' AND m.is_active = true
            ORDER BY m.tenant_id, m.created_at, m.id
         )
         SELECT pi.id, pi.tenant_id, o.email, pi.kind, pi.plan_slug, pi.cycle, pi.units,
                pi.provider, pi.status, pi.amount_cents, pi.discount_cents, c.code AS coupon,
                pi.paid_at
           FROM ${t('payment_intents')} pi
           LEFT JOIN owner o ON o.tenant_id = pi.tenant_id
           LEFT JOIN ${t('coupons')} c ON c.id = pi.coupon_id
          WHERE ${this.where()}
          ORDER BY pi.paid_at DESC, pi.id
          LIMIT ${SALES_PAYMENTS_LIMIT}`,
        [range.from, range.to],
      );
      return rows.map((r) => ({
        id: String(r.id),
        tenantId: String(r.tenant_id),
        email: str(r.email),
        kind: String(r.kind),
        planSlug: str(r.plan_slug),
        cycle: str(r.cycle),
        units: r.units == null ? null : num(r.units),
        provider: String(r.provider),
        status: String(r.status),
        amountCents: num(r.amount_cents),
        discountCents: num(r.discount_cents),
        coupon: str(r.coupon),
        paidAt: new Date(r.paid_at as string | Date).toISOString(),
      }));
    });
  }
}
