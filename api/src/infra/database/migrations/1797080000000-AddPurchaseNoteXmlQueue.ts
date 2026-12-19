import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The queue of full XML requests of the purchase notes: a note marked by the person (or every new
 * note, when the company turned it on) gets the Ciência da Operação and the full XML in the
 * background, at most 20 key queries per hour per company, as NT 2014.002 allows. The window of
 * those queries is kept per company and environment, so the click and the queue share it.
 */
export class AddPurchaseNoteXmlQueue1797080000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.purchase_notes
      ADD COLUMN xml_requested_at timestamptz,
      ADD COLUMN xml_request_attempts smallint NOT NULL DEFAULT 0,
      ADD COLUMN xml_request_error varchar(300)`);
    await runner.query(
      `CREATE INDEX idx_purchase_notes_xml_queue ON ${s}.purchase_notes (tenant_id, company_id, environment, xml_requested_at) WHERE xml_requested_at IS NOT NULL`,
    );
    await runner.query(`ALTER TABLE ${s}.purchase_note_sync_states
      ADD COLUMN auto_request_xml boolean NOT NULL DEFAULT false,
      ADD COLUMN key_window_started_at timestamptz,
      ADD COLUMN key_queries smallint NOT NULL DEFAULT 0`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.purchase_note_sync_states
      DROP COLUMN key_queries,
      DROP COLUMN key_window_started_at,
      DROP COLUMN auto_request_xml`);
    await runner.query(
      `DROP INDEX IF EXISTS ${s}.idx_purchase_notes_xml_queue`,
    );
    await runner.query(`ALTER TABLE ${s}.purchase_notes
      DROP COLUMN xml_request_error,
      DROP COLUMN xml_request_attempts,
      DROP COLUMN xml_requested_at`);
  }
}
