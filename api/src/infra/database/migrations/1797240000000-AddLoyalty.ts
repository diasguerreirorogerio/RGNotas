import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cashback de fidelidade: the rule of each company (percent, on/off) and the movements of each customer
 * (CPF/CNPJ). A note earns once and pays once at most; the entries of a note that did not happen stop counting
 * when the balance is read. Both tables are isolated per tenant.
 */
export class AddLoyalty1797240000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.loyalty_programs (
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      active boolean NOT NULL DEFAULT false,
      cashback_percent numeric(5,2) NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT pk_loyalty_programs PRIMARY KEY (company_id),
      CONSTRAINT ck_loyalty_programs_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_loyalty_programs_percent CHECK (cashback_percent >= 0 AND cashback_percent <= 50)
    )`);
    await runner.query(`CREATE TABLE ${s}.loyalty_entries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      tax_id varchar(14) NOT NULL,
      kind varchar(10) NOT NULL,
      amount_cents bigint NOT NULL,
      nfe_document_id uuid REFERENCES ${s}.nfe_documents(id) ON DELETE CASCADE,
      description varchar(200),
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_loyalty_entries_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_loyalty_entries_kind CHECK (kind IN ('earn', 'redeem', 'adjust'))
    )`);
    await runner.query(
      `CREATE INDEX idx_loyalty_entries_customer ON ${s}.loyalty_entries (tenant_id, environment, company_id, tax_id)`,
    );
    await runner.query(
      `CREATE UNIQUE INDEX uq_loyalty_entries_note_kind ON ${s}.loyalty_entries (nfe_document_id, kind) WHERE nfe_document_id IS NOT NULL`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    for (const table of ['loyalty_programs', 'loyalty_entries']) {
      await runner.query(`ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY`);
      await runner.query(`ALTER TABLE ${s}.${table} FORCE ROW LEVEL SECURITY`);
      await runner.query(
        `CREATE POLICY tenant_isolation_policy ON ${s}.${table} USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
      );
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP TABLE IF EXISTS ${s}.loyalty_entries`);
    await runner.query(`DROP TABLE IF EXISTS ${s}.loyalty_programs`);
  }
}
