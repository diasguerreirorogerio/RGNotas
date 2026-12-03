import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Renewal invoices: the platform admin chooses whether they are sent, how many days before the due
 * date (comma separated, such as "7,1") and how many days after it the plan keeps working (the grace,
 * 7 when unset, as before). The lifecycle ledger accepts the new kinds, so each notice goes once.
 */
export class AddRenewalNotices1794900000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.platform_payment_settings
      ADD COLUMN renewal_notices_enabled boolean,
      ADD COLUMN renewal_notice_days varchar(40),
      ADD COLUMN payment_grace_days smallint CHECK (payment_grace_days BETWEEN 0 AND 30)`);
    await runner.query(
      `ALTER TABLE ${s}.lifecycle_email_sends DROP CONSTRAINT IF EXISTS ck_lifecycle_email_sends_kind`,
    );
    await runner.query(
      `ALTER TABLE ${s}.lifecycle_email_sends ADD CONSTRAINT ck_lifecycle_email_sends_kind CHECK (kind IN ('first-invoice', 'monthly-summary', 'payment-pending', 'weekly-summary', 'renewal-invoice', 'payment-receipt'))`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `DELETE FROM ${s}.lifecycle_email_sends WHERE kind IN ('renewal-invoice', 'payment-receipt')`,
    );
    await runner.query(
      `ALTER TABLE ${s}.lifecycle_email_sends DROP CONSTRAINT IF EXISTS ck_lifecycle_email_sends_kind`,
    );
    await runner.query(
      `ALTER TABLE ${s}.lifecycle_email_sends ADD CONSTRAINT ck_lifecycle_email_sends_kind CHECK (kind IN ('first-invoice', 'monthly-summary', 'payment-pending', 'weekly-summary'))`,
    );
    await runner.query(`ALTER TABLE ${s}.platform_payment_settings
      DROP COLUMN renewal_notices_enabled,
      DROP COLUMN renewal_notice_days,
      DROP COLUMN payment_grace_days`);
  }
}
