import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Admin → Comunicação: the banner every customer sees in the dashboard and the maintenance mode.
 * One row for the whole instance (id 1), global like `platform_payment_settings`: no RLS.
 */
export class CreatePlatformCommunication1795400000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE ${this.schema(runner)}.platform_communication (
      id smallint PRIMARY KEY,
      banner_message varchar(500),
      banner_level varchar(10) NOT NULL DEFAULT 'info',
      banner_until timestamptz,
      maintenance_enabled boolean NOT NULL DEFAULT false,
      maintenance_message varchar(500),
      updated_at timestamptz,
      updated_by_email varchar(320),
      CONSTRAINT ck_platform_communication_single_row CHECK (id = 1),
      CONSTRAINT ck_platform_communication_banner_level CHECK (banner_level IN ('info', 'warning'))
    )`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `DROP TABLE ${this.schema(runner)}.platform_communication`,
    );
  }
}
