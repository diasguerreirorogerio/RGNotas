import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The instance mode chosen in Admin → Cobrança (`cloud` sells plans, `self_hosted` is unlimited
 * with no billing). Null: the `DEPLOYMENT_MODE` of the .env decides. Read before the API and the
 * worker start, so a change applies on their next start (they restart by themselves).
 */
export class AddStoredDeploymentMode1795200000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.platform_payment_settings
      ADD COLUMN deployment_mode varchar(12),
      ADD CONSTRAINT ck_platform_payment_settings_deployment_mode
        CHECK (deployment_mode IS NULL OR deployment_mode IN ('cloud', 'self_hosted'))`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.platform_payment_settings
      DROP CONSTRAINT ck_platform_payment_settings_deployment_mode,
      DROP COLUMN deployment_mode`);
  }
}
