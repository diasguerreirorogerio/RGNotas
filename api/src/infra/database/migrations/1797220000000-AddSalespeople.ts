import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Vendedor e comissão: the salespeople of a company, each with a commission rate, and the sales
 * (NFC-e or NF-e) linked to one of them at the counter. A note is linked to one salesperson at most.
 * Both tables are isolated per tenant.
 */
export class AddSalespeople1797220000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.salespeople (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      name varchar(80) NOT NULL,
      commission_percent numeric(5,2) NOT NULL DEFAULT 0,
      active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_salespeople_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_salespeople_commission CHECK (commission_percent >= 0 AND commission_percent <= 100)
    )`);
    await runner.query(
      `CREATE INDEX idx_salespeople_company ON ${s}.salespeople (tenant_id, environment, company_id)`,
    );
    await runner.query(`CREATE TABLE ${s}.salesperson_sales (
      nfe_document_id uuid NOT NULL REFERENCES ${s}.nfe_documents(id) ON DELETE CASCADE,
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      salesperson_id uuid NOT NULL REFERENCES ${s}.salespeople(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT pk_salesperson_sales PRIMARY KEY (nfe_document_id)
    )`);
    await runner.query(
      `CREATE INDEX idx_salesperson_sales_salesperson ON ${s}.salesperson_sales (salesperson_id)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    for (const table of ['salespeople', 'salesperson_sales']) {
      await runner.query(`ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY`);
      await runner.query(`ALTER TABLE ${s}.${table} FORCE ROW LEVEL SECURITY`);
      await runner.query(
        `CREATE POLICY tenant_isolation_policy ON ${s}.${table} USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
      );
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP TABLE IF EXISTS ${s}.salesperson_sales`);
    await runner.query(`DROP TABLE IF EXISTS ${s}.salespeople`);
  }
}
