import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * NF-e of the regime normal (CRT 3, Lucro Presumido or Real): the CRT 3 in the settings, the default
 * CST of the ICMS and the ICMS, PIS and COFINS rates of the company, and the CST of the ICMS of each
 * item (the Simples items keep using the CSOSN; the values go in `fiscal_calc`).
 */
export class AddNfeRegimeNormal1796910600000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    const t = `${s}.company_nfe_settings`;
    await runner.query(
      `ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ck_company_nfe_settings_crt`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD CONSTRAINT ck_company_nfe_settings_crt CHECK (crt IN (1, 3, 4))`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS default_icms_cst varchar(2) NOT NULL DEFAULT '00'`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS p_icms numeric(7,4)`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS p_pis numeric(7,4)`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS p_cofins numeric(7,4)`,
    );
    await runner.query(
      `ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ck_company_nfe_settings_icms_cst`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD CONSTRAINT ck_company_nfe_settings_icms_cst CHECK (default_icms_cst IN ('00', '20', '40', '41', '50', '51', '60', '90'))`,
    );
    await runner.query(
      `ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ck_company_nfe_settings_normal_rates`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD CONSTRAINT ck_company_nfe_settings_normal_rates CHECK ((p_icms IS NULL OR (p_icms >= 0 AND p_icms <= 100)) AND (p_pis IS NULL OR (p_pis >= 0 AND p_pis <= 100)) AND (p_cofins IS NULL OR (p_cofins >= 0 AND p_cofins <= 100)))`,
    );
    await runner.query(
      `ALTER TABLE ${s}.nfe_document_items ADD COLUMN IF NOT EXISTS icms_cst varchar(2)`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    const t = `${s}.company_nfe_settings`;
    await runner.query(
      `ALTER TABLE ${s}.nfe_document_items DROP COLUMN IF EXISTS icms_cst`,
    );
    await runner.query(
      `ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ck_company_nfe_settings_normal_rates`,
    );
    await runner.query(
      `ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ck_company_nfe_settings_icms_cst`,
    );
    await runner.query(`ALTER TABLE ${t} DROP COLUMN IF EXISTS p_cofins`);
    await runner.query(`ALTER TABLE ${t} DROP COLUMN IF EXISTS p_pis`);
    await runner.query(`ALTER TABLE ${t} DROP COLUMN IF EXISTS p_icms`);
    await runner.query(
      `ALTER TABLE ${t} DROP COLUMN IF EXISTS default_icms_cst`,
    );
    // A company set to CRT 3 goes back to following its tax regime.
    await runner.query(`UPDATE ${t} SET crt = NULL WHERE crt = 3`);
    await runner.query(
      `ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ck_company_nfe_settings_crt`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD CONSTRAINT ck_company_nfe_settings_crt CHECK (crt IN (1, 4))`,
    );
  }
}
