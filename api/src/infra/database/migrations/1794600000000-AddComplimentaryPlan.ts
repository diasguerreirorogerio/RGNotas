import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Complimentary plan: the platform admin puts an account on a paid plan without a charge.
 * `complimentary_since` set means the plan was granted; `complimentary_until` null means it has no end.
 * The reason lives only in the platform admin audit trail. `tenant_billing` keeps its row policies.
 */
export class AddComplimentaryPlan1794600000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.tenant_billing ADD COLUMN IF NOT EXISTS complimentary_since timestamptz`,
    );
    await runner.query(
      `ALTER TABLE ${s}.tenant_billing ADD COLUMN IF NOT EXISTS complimentary_until timestamptz`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.tenant_billing DROP COLUMN IF EXISTS complimentary_until`,
    );
    await runner.query(
      `ALTER TABLE ${s}.tenant_billing DROP COLUMN IF EXISTS complimentary_since`,
    );
  }
}
