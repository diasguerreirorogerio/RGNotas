import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "Cobrar com Pix" in the company's own Efí account, beside Woovi. For an Efí account the
 * encrypted column holds the client id, the client secret, the .p12 and the Pix key (as JSON).
 */
export class AddEfiPixAccounts1796500000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.tenant_pix_accounts
      DROP CONSTRAINT ck_tenant_pix_accounts_provider,
      ADD CONSTRAINT ck_tenant_pix_accounts_provider CHECK (provider IN ('woovi', 'efi'))`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `DELETE FROM ${s}.tenant_pix_accounts WHERE provider = 'efi'`,
    );
    await runner.query(`ALTER TABLE ${s}.tenant_pix_accounts
      DROP CONSTRAINT ck_tenant_pix_accounts_provider,
      ADD CONSTRAINT ck_tenant_pix_accounts_provider CHECK (provider IN ('woovi'))`);
  }
}
