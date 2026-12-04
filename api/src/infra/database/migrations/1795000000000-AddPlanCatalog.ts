import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Plans managed in Admin → Planos: prices, sale state and order live in `plans` (they were in the
 * code). Each workspace keeps the price it bought (`tenant_billing.locked_*`), so a price change
 * reaches new subscribers only; workspaces paying a plan today keep today's prices.
 */
export class AddPlanCatalog1795000000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.plans
      ADD COLUMN monthly_price_cents integer,
      ADD COLUMN annual_monthly_cents integer,
      ADD COLUMN sellable boolean NOT NULL DEFAULT false,
      ADD COLUMN visibility varchar(10) NOT NULL DEFAULT 'public',
      ADD COLUMN featured boolean NOT NULL DEFAULT false,
      ADD COLUMN sort_order integer NOT NULL DEFAULT 0,
      ADD COLUMN price_version integer NOT NULL DEFAULT 1,
      ADD CONSTRAINT ck_plans_visibility CHECK ("visibility" IN ('public', 'unlisted')),
      ADD CONSTRAINT ck_plans_prices CHECK ("monthly_price_cents" >= 0 AND "annual_monthly_cents" >= 0)`);
    // Today's catalog, as the code had it.
    for (const [slug, monthly, annual, order, featured] of [
      ['solo', 5990, 4190, 10, false],
      ['equipe', 11990, 8390, 20, true],
      ['empresa', 23990, 16790, 30, false],
      ['escala', 39990, 27990, 40, false],
    ] as const)
      await runner.query(
        `UPDATE ${s}.plans SET monthly_price_cents = $2, annual_monthly_cents = $3, sellable = true, sort_order = $4, featured = $5 WHERE slug = $1`,
        [slug, monthly, annual, order, featured],
      );
    await runner.query(`ALTER TABLE ${s}.tenant_billing
      ADD COLUMN locked_monthly_cents integer,
      ADD COLUMN locked_annual_monthly_cents integer`);
    // Workspaces on a paid plan keep the price they have today.
    await runner.query(`UPDATE ${s}.tenant_billing tb
      SET locked_monthly_cents = p.monthly_price_cents,
          locked_annual_monthly_cents = p.annual_monthly_cents
      FROM ${s}.tenants t
      JOIN ${s}.plans p ON p.id = t.plan_id
      WHERE t.id = tb.tenant_id AND p.monthly_price_cents IS NOT NULL AND tb.paid_until IS NOT NULL`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.tenant_billing
      DROP COLUMN locked_monthly_cents,
      DROP COLUMN locked_annual_monthly_cents`);
    await runner.query(`ALTER TABLE ${s}.plans
      DROP CONSTRAINT ck_plans_visibility,
      DROP CONSTRAINT ck_plans_prices,
      DROP COLUMN monthly_price_cents,
      DROP COLUMN annual_monthly_cents,
      DROP COLUMN sellable,
      DROP COLUMN visibility,
      DROP COLUMN featured,
      DROP COLUMN sort_order,
      DROP COLUMN price_version`);
  }
}
