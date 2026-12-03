import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pix on the admin's own key (a bank account without a Pix API, such as Nubank): a static QR Code,
 * confirmed by hand or by importing the bank statement. The key is printed in every QR, so it is not
 * a secret and is stored as plain text.
 */
export class AddPixKeyPaymentSettings1794800000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE ${this.schema(runner)}.platform_payment_settings
      ADD COLUMN pix_key_enabled boolean,
      ADD COLUMN pix_key varchar(77),
      ADD COLUMN pix_key_name varchar(25),
      ADD COLUMN pix_key_city varchar(15)`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE ${this.schema(runner)}.platform_payment_settings
      DROP COLUMN pix_key_enabled,
      DROP COLUMN pix_key,
      DROP COLUMN pix_key_name,
      DROP COLUMN pix_key_city`);
  }
}
