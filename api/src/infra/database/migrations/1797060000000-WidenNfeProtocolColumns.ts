import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Columns that keep a protocol the SEFAZ returned (`nProt`). The layout gives it 15 digits, but on
 * 13/02/2026 the SEFAZ-GO authorized notes with 17 and regenerated them later. A protocol longer than
 * the column would fail the save of a note the SEFAZ already authorized, so they go from 20 to 64.
 * Widening a varchar in Postgres changes only the catalogue: no table rewrite.
 */
const PROTOCOL_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ['nfe_documents', 'protocol'],
  ['nfe_document_events', 'protocol'],
  ['nfe_inutilizations', 'protocol'],
  ['purchase_notes', 'awareness_protocol'],
  ['purchase_notes', 'manifestation_protocol'],
];

const PROTOCOL_LENGTH = 64;

export class WidenNfeProtocolColumns1797060000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    for (const [table, column] of PROTOCOL_COLUMNS)
      await runner.query(
        `ALTER TABLE ${s}.${table} ALTER COLUMN ${column} TYPE varchar(${PROTOCOL_LENGTH})`,
      );
  }

  /** Fails, keeping the data, if a longer protocol was saved in the meantime. */
  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    for (const [table, column] of PROTOCOL_COLUMNS)
      await runner.query(
        `ALTER TABLE ${s}.${table} ALTER COLUMN ${column} TYPE varchar(20)`,
      );
  }
}
