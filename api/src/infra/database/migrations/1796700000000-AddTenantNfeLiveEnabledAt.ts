import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The per-account release of NF-e and NFC-e in production (Admin → Contas → "Liberar produção").
 * Production needs both this date and the platform switch `NFE_PRODUCTION_ENABLED`; homologação
 * never looks at it. Null: not released (every account starts so).
 */
export class AddTenantNfeLiveEnabledAt1796700000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      `ALTER TABLE ${this.schema(runner)}.tenants ADD COLUMN IF NOT EXISTS nfe_live_enabled_at timestamptz NULL`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `ALTER TABLE ${this.schema(runner)}.tenants DROP COLUMN IF EXISTS nfe_live_enabled_at`,
    );
  }
}
