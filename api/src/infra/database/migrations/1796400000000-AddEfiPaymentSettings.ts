import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Efí (Pix API with mTLS) on Admin → Cobrança: the client id, the client secret and the .p12
 * certificate are stored encrypted; the Pix key is printed in every charge, so it is plain text.
 * `pix_provider` picks who charges the "Pix" method: Woovi (null, the default) or Efí.
 */
export class AddEfiPaymentSettings1796400000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.platform_payment_settings
      ADD COLUMN efi_enabled boolean,
      ADD COLUMN efi_sandbox boolean,
      ADD COLUMN efi_client_id_enc text,
      ADD COLUMN efi_client_secret_enc text,
      ADD COLUMN efi_certificate_enc text,
      ADD COLUMN efi_pix_key varchar(77),
      ADD COLUMN efi_webhook_token_enc text,
      ADD COLUMN pix_provider varchar(10),
      ADD CONSTRAINT ck_platform_payment_settings_pix_provider
        CHECK (pix_provider IS NULL OR pix_provider IN ('woovi', 'efi'))`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.platform_payment_settings
      DROP CONSTRAINT ck_platform_payment_settings_pix_provider,
      DROP COLUMN efi_enabled,
      DROP COLUMN efi_sandbox,
      DROP COLUMN efi_client_id_enc,
      DROP COLUMN efi_client_secret_enc,
      DROP COLUMN efi_certificate_enc,
      DROP COLUMN efi_pix_key,
      DROP COLUMN efi_webhook_token_enc,
      DROP COLUMN pix_provider`);
  }
}
