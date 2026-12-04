import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * An account suspended by the platform admin (Admin → Usuários): its members, API keys, MCP
 * connections, schedules and inbound integrations stop until it is reactivated. Nothing is
 * deleted. The reason is for the team; the account only sees that it is suspended.
 */
export class AddTenantSuspension1795300000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.tenants
      ADD COLUMN suspended_at timestamptz,
      ADD COLUMN suspended_reason varchar(500)`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.tenants
      DROP COLUMN suspended_reason,
      DROP COLUMN suspended_at`);
  }
}
