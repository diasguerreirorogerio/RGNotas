import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * What happened to each e-mail put on the queue (Admin → E-mails): queued, sent or failed, with
 * the last error. Global, not a tenant's, so there is no RLS (like `platform_payment_settings`).
 * Login codes never store a subject. Rows are purged after 30 days by the worker.
 */
export class AddEmailLog1796600000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.email_log (
      email_id varchar(80) PRIMARY KEY,
      kind varchar(40) NOT NULL,
      recipient varchar(320) NOT NULL,
      subject varchar(300),
      status varchar(10) NOT NULL DEFAULT 'queued',
      attempts integer NOT NULL DEFAULT 0,
      error varchar(500),
      provider_id varchar(200),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_email_log_status CHECK (status IN ('queued', 'sent', 'failed'))
    )`);
    await runner.query(
      `CREATE INDEX ix_email_log_created_at ON ${s}.email_log (created_at DESC)`,
    );
    await runner.query(
      `CREATE INDEX ix_email_log_recipient ON ${s}.email_log (recipient, created_at DESC)`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE ${this.schema(runner)}.email_log`);
  }
}
