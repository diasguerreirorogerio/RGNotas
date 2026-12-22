import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lot and expiry of each item of an NF-e or NFC-e (`rastro`): a list kept with the item, so a later
 * attempt builds the same XML. Null = no lot informed.
 */
export class AddNfeItemBatches1797200000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.nfe_document_items ADD COLUMN IF NOT EXISTS batches jsonb`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.nfe_document_items DROP COLUMN IF EXISTS batches`,
    );
  }
}
