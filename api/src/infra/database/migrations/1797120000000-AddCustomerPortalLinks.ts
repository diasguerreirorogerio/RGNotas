import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The page where a customer of a company sees and downloads the notes issued to them (by CPF or
 * CNPJ) and pays what is open, without signing in. The link carries a random token: the database
 * keeps its hash (what the public page searches) and the token encrypted (to show the link again).
 * One active link per company and customer; a new one revokes the old. Isolated per tenant.
 */
export class AddCustomerPortalLinks1797120000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.customer_portal_links (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      tax_id varchar(14) NOT NULL,
      token_hash char(64) NOT NULL,
      token_ciphertext text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      revoked_at timestamptz,
      CONSTRAINT ck_customer_portal_links_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_customer_portal_links_tax_id CHECK (tax_id ~ '^[0-9A-Z]{11,14}$')
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_customer_portal_links_token ON ${s}.customer_portal_links (token_hash)`,
    );
    await runner.query(
      `CREATE UNIQUE INDEX uq_customer_portal_links_active ON ${s}.customer_portal_links (tenant_id, company_id, tax_id) WHERE revoked_at IS NULL`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    await runner.query(
      `ALTER TABLE ${s}.customer_portal_links ENABLE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `ALTER TABLE ${s}.customer_portal_links FORCE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `CREATE POLICY tenant_isolation_policy ON ${s}.customer_portal_links USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `DROP TABLE IF EXISTS ${this.schema(runner)}.customer_portal_links`,
    );
  }
}
