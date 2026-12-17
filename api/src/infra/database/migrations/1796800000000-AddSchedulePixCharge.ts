import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Monthly Pix charge of a recurring schedule: `invoice_schedules.pix_charge` holds the options
 * (due days, e-mail, reminders; null = no charge), and each issued run records whether its charge
 * is still waiting for the note to be authorized (`pending`), was created, skipped or failed.
 */
export class AddSchedulePixCharge1796800000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.invoice_schedules ADD COLUMN IF NOT EXISTS pix_charge jsonb NULL`,
    );
    await runner.query(
      `ALTER TABLE ${s}.invoice_schedule_runs ADD COLUMN IF NOT EXISTS charge_status varchar(10) NULL, ADD COLUMN IF NOT EXISTS charge_error text NULL`,
    );
    await runner.query(
      `ALTER TABLE ${s}.invoice_schedule_runs ADD CONSTRAINT ck_invoice_schedule_runs_charge_status CHECK (charge_status IS NULL OR charge_status IN ('pending','created','skipped','failed'))`,
    );
    await runner.query(
      `CREATE INDEX IF NOT EXISTS idx_invoice_schedule_runs_charge_pending ON ${s}.invoice_schedule_runs (created_at) WHERE charge_status = 'pending'`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `DROP INDEX IF EXISTS ${s}.idx_invoice_schedule_runs_charge_pending`,
    );
    await runner.query(
      `ALTER TABLE ${s}.invoice_schedule_runs DROP CONSTRAINT IF EXISTS ck_invoice_schedule_runs_charge_status, DROP COLUMN IF EXISTS charge_error, DROP COLUMN IF EXISTS charge_status`,
    );
    await runner.query(
      `ALTER TABLE ${s}.invoice_schedules DROP COLUMN IF EXISTS pix_charge`,
    );
  }
}
