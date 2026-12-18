import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * MEI and Simples without the regular option: whether the DPS declares the IBS/CBS
 * classification from 01/01/2027. False for every existing profile, so nothing changes
 * until a company turns it on.
 */
export class AddFiscalProfileIbsCbsSimplesDeclaration1796900000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.company_fiscal_profiles
         ADD COLUMN IF NOT EXISTS ibs_cbs_simples_declaration boolean NOT NULL DEFAULT false`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.company_fiscal_profiles DROP COLUMN IF EXISTS ibs_cbs_simples_declaration`,
    );
  }
}
