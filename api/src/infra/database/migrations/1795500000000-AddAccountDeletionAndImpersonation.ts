import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Admin → Usuários:
 * - "Excluir conta (LGPD)": the person's data is erased and the account is closed for good
 *   (`deleted_at`). Issued invoices stay, only for the legal retention period.
 * - "Ver como o cliente": a read-only browser session of the customer, opened by a platform
 *   admin for 30 minutes, with the reason. The admin's id marks it, so it can be told apart.
 */
export class AddAccountDeletionAndImpersonation1795500000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.auth_users ADD COLUMN deleted_at timestamptz`,
    );
    await runner.query(
      `ALTER TABLE ${s}.tenants ADD COLUMN deleted_at timestamptz`,
    );
    await runner.query(`ALTER TABLE ${s}.auth_sessions
      ADD COLUMN impersonator_user_id uuid,
      ADD COLUMN impersonation_reason varchar(500)`);
    // One browser session per person still holds, but the admin's view of the customer does
    // not count: it never signs the customer out.
    await runner.query(
      `DROP INDEX ${s}."uq_auth_sessions_one_active_web_per_user"`,
    );
    await runner.query(
      `CREATE UNIQUE INDEX "uq_auth_sessions_one_active_web_per_user" ON ${s}."auth_sessions" ("auth_user_id") WHERE "kind" = 'web' AND "revoked_at" IS NULL AND "impersonator_user_id" IS NULL`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `UPDATE ${s}.auth_sessions SET revoked_at = now() WHERE impersonator_user_id IS NOT NULL AND revoked_at IS NULL`,
    );
    await runner.query(
      `DROP INDEX ${s}."uq_auth_sessions_one_active_web_per_user"`,
    );
    await runner.query(
      `CREATE UNIQUE INDEX "uq_auth_sessions_one_active_web_per_user" ON ${s}."auth_sessions" ("auth_user_id") WHERE "kind" = 'web' AND "revoked_at" IS NULL`,
    );
    await runner.query(`ALTER TABLE ${s}.auth_sessions
      DROP COLUMN impersonation_reason,
      DROP COLUMN impersonator_user_id`);
    await runner.query(`ALTER TABLE ${s}.tenants DROP COLUMN deleted_at`);
    await runner.query(`ALTER TABLE ${s}.auth_users DROP COLUMN deleted_at`);
  }
}
