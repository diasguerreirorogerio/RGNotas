import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * IBS/CBS of the Simples Nacional in the NF-e and NFC-e (NT 2026.005): a switch per company (off by
 * default), the activity code of the items (`cAtivSN`) and the effective IBS and CBS rates that the
 * accountant informs (`gTribSN`).
 */
export class AddNfeIbsCbsSimples1794500000000 implements MigrationInterface {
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
      `ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS ibs_cbs_simples boolean NOT NULL DEFAULT false`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS c_ativ_sn varchar(2) NOT NULL DEFAULT '01'`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS p_ibs_sn numeric(7,4)`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS p_cbs_sn numeric(7,4)`,
    );
    await runner.query(
      `ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ck_company_nfe_settings_c_ativ_sn`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD CONSTRAINT ck_company_nfe_settings_c_ativ_sn CHECK (c_ativ_sn IN ('01', '02', '03', '04', '90'))`,
    );
    await runner.query(
      `ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ck_company_nfe_settings_p_ibs_cbs_sn`,
    );
    await runner.query(
      `ALTER TABLE ${t} ADD CONSTRAINT ck_company_nfe_settings_p_ibs_cbs_sn CHECK ((p_ibs_sn IS NULL OR (p_ibs_sn >= 0 AND p_ibs_sn <= 100)) AND (p_cbs_sn IS NULL OR (p_cbs_sn >= 0 AND p_cbs_sn <= 100)))`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    const t = `${s}.company_nfe_settings`;
    await runner.query(
      `ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ck_company_nfe_settings_p_ibs_cbs_sn`,
    );
    await runner.query(
      `ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ck_company_nfe_settings_c_ativ_sn`,
    );
    await runner.query(`ALTER TABLE ${t} DROP COLUMN IF EXISTS p_cbs_sn`);
    await runner.query(`ALTER TABLE ${t} DROP COLUMN IF EXISTS p_ibs_sn`);
    await runner.query(`ALTER TABLE ${t} DROP COLUMN IF EXISTS c_ativ_sn`);
    await runner.query(
      `ALTER TABLE ${t} DROP COLUMN IF EXISTS ibs_cbs_simples`,
    );
  }
}
