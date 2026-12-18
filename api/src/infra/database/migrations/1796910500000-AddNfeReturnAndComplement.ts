import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * NF-e de devolução (finNFe 4) and complementar (finNFe 2): the direction of the note (`tp_nf`, 0
 * entrada or 1 saída) and the access keys it refers to (`NFref/refNFe`). Every existing note is a
 * normal saída with no reference, which the defaults keep.
 */
export class AddNfeReturnAndComplement1796910500000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.nfe_documents ADD COLUMN IF NOT EXISTS tp_nf smallint NOT NULL DEFAULT 1, ADD COLUMN IF NOT EXISTS referenced_keys jsonb NOT NULL DEFAULT '[]'::jsonb`,
    );
    await runner.query(
      `ALTER TABLE ${s}.nfe_documents ADD CONSTRAINT ck_nfe_documents_tp_nf CHECK (tp_nf IN (0, 1))`,
    );
    await runner.query(
      `ALTER TABLE ${s}.nfe_documents ADD CONSTRAINT ck_nfe_documents_referenced_keys CHECK (jsonb_typeof(referenced_keys) = 'array')`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.nfe_documents DROP CONSTRAINT IF EXISTS ck_nfe_documents_referenced_keys, DROP CONSTRAINT IF EXISTS ck_nfe_documents_tp_nf, DROP COLUMN IF EXISTS referenced_keys, DROP COLUMN IF EXISTS tp_nf`,
    );
  }
}
