import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PlatformReadSession } from '../platform-read-session';
import { schemaQualifier } from './schema-qualifier';

export type PlanSubscriberCounts = {
  total: number;
  paying: number;
  complimentary: number;
};

/** Admin → Planos: how many workspaces are on each plan, paying or granted. */
@Injectable()
export class PlatformPlansReadRepository {
  private readonly t: (table: string) => string;

  constructor(
    private readonly session: PlatformReadSession,
    @InjectDataSource() dataSource: DataSource,
  ) {
    this.t = schemaQualifier(dataSource);
  }

  list(now: Date): Promise<Map<string, PlanSubscriberCounts>> {
    return this.session.run(async (q) => {
      const rows = await q<{
        slug: string;
        total: number | string;
        paying: number | string;
        complimentary: number | string;
      }>(
        `SELECT p.slug,
                count(t.id) AS total,
                count(t.id) FILTER (
                  WHERE b.complimentary_since IS NULL AND b.paid_until > $1::timestamptz
                ) AS paying,
                count(t.id) FILTER (WHERE b.complimentary_since IS NOT NULL) AS complimentary
         FROM ${this.t('plans')} p
         LEFT JOIN ${this.t('tenants')} t ON t.plan_id = p.id
         LEFT JOIN ${this.t('tenant_billing')} b ON b.tenant_id = t.id
         GROUP BY p.slug`,
        [now],
      );
      return new Map(
        rows.map((r) => [
          r.slug,
          {
            total: Number(r.total),
            paying: Number(r.paying),
            complimentary: Number(r.complimentary),
          },
        ]),
      );
    });
  }
}
