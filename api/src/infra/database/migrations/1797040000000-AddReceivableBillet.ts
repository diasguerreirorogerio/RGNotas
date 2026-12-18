import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Boleto com Pix (Efí's "Bolix") on a receivable. `billet_custom_id` is our id of the charge at Efí
 * (`nfcob-<uuid>`, the same as the Pix part when Efí returns one); `billet_notify_hash` is the
 * SHA-256 of the secret token in the notification URL given to Efí for this charge.
 */
export class AddReceivableBillet1797040000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.invoice_receivables
      ADD COLUMN billet_charge_id bigint,
      ADD COLUMN billet_custom_id varchar(80),
      ADD COLUMN billet_barcode varchar(60),
      ADD COLUMN billet_link text,
      ADD COLUMN billet_pdf_url text,
      ADD COLUMN billet_notify_hash varchar(64),
      DROP CONSTRAINT ck_invoice_receivables_paid_via,
      ADD CONSTRAINT ck_invoice_receivables_paid_via CHECK (paid_via IS NULL OR paid_via IN ('pix', 'boleto', 'manual'))`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_invoice_receivables_billet_custom ON ${s}.invoice_receivables (billet_custom_id) WHERE billet_custom_id IS NOT NULL`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `DROP INDEX IF EXISTS ${s}.uq_invoice_receivables_billet_custom`,
    );
    await runner.query(
      `UPDATE ${s}.invoice_receivables SET paid_via = 'manual' WHERE paid_via = 'boleto'`,
    );
    await runner.query(`ALTER TABLE ${s}.invoice_receivables
      DROP CONSTRAINT ck_invoice_receivables_paid_via,
      ADD CONSTRAINT ck_invoice_receivables_paid_via CHECK (paid_via IS NULL OR paid_via IN ('pix', 'manual')),
      DROP COLUMN IF EXISTS billet_notify_hash,
      DROP COLUMN IF EXISTS billet_pdf_url,
      DROP COLUMN IF EXISTS billet_link,
      DROP COLUMN IF EXISTS billet_barcode,
      DROP COLUMN IF EXISTS billet_custom_id,
      DROP COLUMN IF EXISTS billet_charge_id`);
  }
}
