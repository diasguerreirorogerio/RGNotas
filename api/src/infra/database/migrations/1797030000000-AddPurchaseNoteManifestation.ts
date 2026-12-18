import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The conclusive answer of the recipient to a purchase note (manifestação do destinatário): the
 * operation was confirmed (210200), is unknown to the company (210220) or did not happen (210240,
 * with its reason). One per note; the ciência (210210) stays in its own columns.
 */
export class AddPurchaseNoteManifestation1797030000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.purchase_notes
      ADD COLUMN manifestation varchar(12),
      ADD COLUMN manifestation_at timestamptz,
      ADD COLUMN manifestation_protocol varchar(20),
      ADD COLUMN manifestation_reason varchar(255),
      ADD CONSTRAINT ck_purchase_notes_manifestation CHECK (
        (manifestation IS NULL AND manifestation_at IS NULL)
        OR (manifestation IN ('confirmed', 'unknown', 'not_done') AND manifestation_at IS NOT NULL)
      )`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.purchase_notes
      DROP CONSTRAINT ck_purchase_notes_manifestation,
      DROP COLUMN manifestation_reason,
      DROP COLUMN manifestation_protocol,
      DROP COLUMN manifestation_at,
      DROP COLUMN manifestation`);
  }
}
