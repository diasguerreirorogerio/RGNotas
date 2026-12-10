import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Contas a receber: a receivable can remind the customer by e-mail (a day before, on the due day
 * and 3 days after). `reminder_stage` is the last reminder sent (0 none, 1 before, 2 due day,
 * 3 overdue), so each one goes once.
 */
export class AddReceivableReminders1796200000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.invoice_receivables
      ADD COLUMN remind boolean NOT NULL DEFAULT false,
      ADD COLUMN reminder_stage smallint NOT NULL DEFAULT 0,
      ADD COLUMN last_reminder_at timestamptz,
      ADD CONSTRAINT ck_invoice_receivables_reminder_stage CHECK (reminder_stage BETWEEN 0 AND 3)`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.invoice_receivables
      DROP CONSTRAINT IF EXISTS ck_invoice_receivables_reminder_stage,
      DROP COLUMN IF EXISTS last_reminder_at,
      DROP COLUMN IF EXISTS reminder_stage,
      DROP COLUMN IF EXISTS remind`);
  }
}
