import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sessions and devices: a person may stay signed in on several browsers (the app keeps at most
 * 10 open and ends the oldest), and each session remembers what Settings shows about it: the
 * browser (user agent), the IP cut to its network (never the full address), how it signed in
 * and when it was last used.
 */
export class AddSessionDevices1795900000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.auth_sessions
      ADD COLUMN user_agent varchar(400),
      ADD COLUMN ip_prefix varchar(64),
      ADD COLUMN login_method varchar(32),
      ADD COLUMN last_seen_at timestamptz`);
    await runner.query(
      `DROP INDEX ${s}."uq_auth_sessions_one_active_web_per_user"`,
    );
    // The browser sessions of a person, newest first: the list in Settings and the
    // "have we seen this device?" check of the new sign-in notice.
    await runner.query(
      `CREATE INDEX "idx_auth_sessions_web_user_created" ON ${s}."auth_sessions" ("auth_user_id", "created_at" DESC) WHERE "kind" = 'web' AND "impersonator_user_id" IS NULL`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP INDEX ${s}."idx_auth_sessions_web_user_created"`);
    // Back to one browser session per person: keep only the newest open one.
    await runner.query(`UPDATE ${s}.auth_sessions AS a SET revoked_at = now()
      WHERE a.kind = 'web' AND a.revoked_at IS NULL AND a.impersonator_user_id IS NULL
        AND EXISTS (SELECT 1 FROM ${s}.auth_sessions b
          WHERE b.auth_user_id = a.auth_user_id AND b.kind = 'web' AND b.revoked_at IS NULL
            AND b.impersonator_user_id IS NULL
            AND (b.created_at, b.id) > (a.created_at, a.id))`);
    await runner.query(
      `CREATE UNIQUE INDEX "uq_auth_sessions_one_active_web_per_user" ON ${s}."auth_sessions" ("auth_user_id") WHERE "kind" = 'web' AND "revoked_at" IS NULL AND "impersonator_user_id" IS NULL`,
    );
    await runner.query(`ALTER TABLE ${s}.auth_sessions
      DROP COLUMN last_seen_at,
      DROP COLUMN login_method,
      DROP COLUMN ip_prefix,
      DROP COLUMN user_agent`);
  }
}
