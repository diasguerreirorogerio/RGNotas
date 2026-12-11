import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Passkeys (WebAuthn): the credentials of each user (public key only) and the short-lived
 * challenges of a registration or a sign-in. Per user, never per tenant: no RLS.
 */
export class AddPasskeys1796300000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.auth_passkeys (
      id uuid PRIMARY KEY,
      auth_user_id uuid NOT NULL REFERENCES ${s}.auth_users(id) ON DELETE CASCADE,
      credential_id text NOT NULL,
      public_key bytea NOT NULL,
      counter bigint NOT NULL DEFAULT 0,
      transports jsonb NOT NULL DEFAULT '[]'::jsonb,
      device_type text NOT NULL,
      backed_up boolean NOT NULL DEFAULT false,
      name text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      last_used_at timestamptz,
      CONSTRAINT chk_auth_passkeys_counter CHECK (counter >= 0),
      CONSTRAINT chk_auth_passkeys_device_type CHECK (device_type IN ('singleDevice', 'multiDevice')),
      CONSTRAINT chk_auth_passkeys_name CHECK (char_length(name) BETWEEN 1 AND 60)
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_auth_passkeys_credential ON ${s}.auth_passkeys (credential_id)`,
    );
    await runner.query(
      `CREATE INDEX idx_auth_passkeys_user ON ${s}.auth_passkeys (auth_user_id)`,
    );
    await runner.query(`CREATE TABLE ${s}.auth_passkey_challenges (
      id uuid PRIMARY KEY,
      purpose text NOT NULL,
      challenge text NOT NULL,
      auth_user_id uuid REFERENCES ${s}.auth_users(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_auth_passkey_challenges_purpose CHECK (purpose IN ('register', 'login')),
      CONSTRAINT chk_auth_passkey_challenges_user CHECK ((purpose = 'register') = (auth_user_id IS NOT NULL))
    )`);
    await runner.query(
      `CREATE INDEX idx_auth_passkey_challenges_expires ON ${s}.auth_passkey_challenges (expires_at)`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP TABLE IF EXISTS ${s}.auth_passkey_challenges`);
    await runner.query(`DROP TABLE IF EXISTS ${s}.auth_passkeys`);
  }
}
