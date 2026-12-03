import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stripe and Woovi settings edited on Admin → Cobrança: one row for the whole instance (id 1).
 * Global, not a tenant's, so there is no RLS (like `nfe_contingency_states`). Keys and tokens
 * are stored encrypted with SECRETS_ENCRYPTION_KEY; a null column falls back to the .env value.
 */
export class CreatePlatformPaymentSettings1794700000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE ${this.schema(runner)}.platform_payment_settings (
      id smallint PRIMARY KEY,
      stripe_enabled boolean,
      stripe_secret_key_enc text,
      stripe_webhook_secret_enc text,
      stripe_portal_configuration_id varchar(120),
      stripe_webhook_endpoint_id varchar(120),
      woovi_enabled boolean,
      woovi_app_id_enc text,
      woovi_webhook_token_enc text,
      checkout_display_name varchar(60),
      updated_at timestamptz,
      updated_by_email varchar(320),
      CONSTRAINT ck_platform_payment_settings_single_row CHECK (id = 1)
    )`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `DROP TABLE ${this.schema(runner)}.platform_payment_settings`,
    );
  }
}
