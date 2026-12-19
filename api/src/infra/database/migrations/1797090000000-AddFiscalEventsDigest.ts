import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The daily summary of the events of the notes (Painel de eventos), per company and environment:
 * off by default; once turned on, the worker e-mails the admins each morning when something asks for
 * attention (a purchase note cancelled or corrected, an answer deadline close, a rejected event, a
 * stopped search). Production only, like every account notice.
 */
export class AddFiscalEventsDigest1797090000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      `ALTER TABLE ${this.schema(runner)}.purchase_note_sync_states ADD COLUMN events_digest boolean NOT NULL DEFAULT false`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `ALTER TABLE ${this.schema(runner)}.purchase_note_sync_states DROP COLUMN events_digest`,
    );
  }
}
