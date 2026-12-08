import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Two-step verification (TOTP): the authenticator of each user (secret encrypted, hashes of the
 * recovery codes) and the sign-ins waiting for the second step. Per user, never per tenant: no RLS.
 */
export class AddTwoFactorAuth1795800000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.auth_user_two_factor (
      auth_user_id uuid PRIMARY KEY REFERENCES ${s}.auth_users(id) ON DELETE CASCADE,
      secret_encrypted text,
      pending_secret_encrypted text,
      enabled_at timestamptz,
      last_used_step bigint,
      recovery_code_hashes jsonb NOT NULL DEFAULT '[]'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_auth_user_two_factor_enabled CHECK ((enabled_at IS NULL) = (secret_encrypted IS NULL))
    )`);
    await runner.query(`CREATE TABLE ${s}.auth_two_factor_challenges (
      id uuid PRIMARY KEY,
      token_hash text NOT NULL,
      auth_user_id uuid NOT NULL REFERENCES ${s}.auth_users(id) ON DELETE CASCADE,
      is_new_user boolean NOT NULL DEFAULT false,
      user_agent text NOT NULL,
      next text,
      setup_secret_encrypted text,
      attempts integer NOT NULL DEFAULT 0,
      expires_at timestamptz NOT NULL,
      consumed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT chk_auth_two_factor_challenges_attempts CHECK (attempts >= 0)
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_auth_two_factor_challenges_token ON ${s}.auth_two_factor_challenges (token_hash)`,
    );
    await runner.query(
      `CREATE INDEX idx_auth_two_factor_challenges_user ON ${s}.auth_two_factor_challenges (auth_user_id)`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP TABLE IF EXISTS ${s}.auth_two_factor_challenges`);
    await runner.query(`DROP TABLE IF EXISTS ${s}.auth_user_two_factor`);
  }
}
