import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Admin → Inadimplência: "dar mais dias". Until this day (São Paulo) the unpaid plan is neither
 * warned about nor suspended; the suspension date moves to it when it is later.
 */
export class AddNonpaymentHold1795700000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.tenant_billing ADD COLUMN nonpayment_hold_until date`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.tenant_billing DROP COLUMN IF EXISTS nonpayment_hold_until`,
    );
  }
}
