import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Unpaid plans: after the grace, the platform admin chooses how many days the account still has
 * before it is suspended automatically (15 when unset, 0 turns it off). A suspension now records
 * who did it: the platform admin (`admin`) or the unpaid plan (`nonpayment`), which lifts by
 * itself once the plan is paid. The lifecycle ledger accepts the notices about it, so each goes once.
 */
export class AddNonpaymentSuspension1795600000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.platform_payment_settings
      ADD COLUMN nonpayment_suspend_days smallint CHECK (nonpayment_suspend_days BETWEEN 0 AND 90)`);
    await runner.query(`ALTER TABLE ${s}.tenants
      ADD COLUMN suspension_kind varchar(16) CHECK (suspension_kind IN ('admin','nonpayment'))`);
    await runner.query(
      `UPDATE ${s}.tenants SET suspension_kind = 'admin' WHERE suspended_at IS NOT NULL`,
    );
    await runner.query(
      `ALTER TABLE ${s}.lifecycle_email_sends DROP CONSTRAINT IF EXISTS ck_lifecycle_email_sends_kind`,
    );
    await runner.query(
      `ALTER TABLE ${s}.lifecycle_email_sends ADD CONSTRAINT ck_lifecycle_email_sends_kind CHECK (kind IN ('first-invoice', 'monthly-summary', 'payment-pending', 'weekly-summary', 'renewal-invoice', 'payment-receipt', 'nonpayment'))`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `DELETE FROM ${s}.lifecycle_email_sends WHERE kind = 'nonpayment'`,
    );
    await runner.query(
      `ALTER TABLE ${s}.lifecycle_email_sends DROP CONSTRAINT IF EXISTS ck_lifecycle_email_sends_kind`,
    );
    await runner.query(
      `ALTER TABLE ${s}.lifecycle_email_sends ADD CONSTRAINT ck_lifecycle_email_sends_kind CHECK (kind IN ('first-invoice', 'monthly-summary', 'payment-pending', 'weekly-summary', 'renewal-invoice', 'payment-receipt'))`,
    );
    await runner.query(`ALTER TABLE ${s}.tenants DROP COLUMN suspension_kind`);
    await runner.query(`ALTER TABLE ${s}.platform_payment_settings
      DROP COLUMN nonpayment_suspend_days`);
  }
}
