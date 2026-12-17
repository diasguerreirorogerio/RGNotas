import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Orçamentos: what a company proposes to a customer before the NFS-e. A quote keeps the
 * customer and the service as the new-invoice form takes them, and the invoice it became.
 * Numbered per workspace and environment. Isolated per tenant.
 */
export class AddQuotes1796990000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.quotes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      number integer NOT NULL,
      customer jsonb NOT NULL,
      description text NOT NULL,
      service_code varchar(6) NOT NULL,
      municipality_code varchar(7),
      amount_cents bigint NOT NULL,
      notes text,
      valid_until date,
      status varchar(12) NOT NULL DEFAULT 'open',
      invoice_id uuid,
      invoiced_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_quotes_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_quotes_status CHECK (status IN ('open', 'accepted', 'declined', 'invoiced')),
      CONSTRAINT ck_quotes_amount CHECK (amount_cents > 0),
      CONSTRAINT ck_quotes_service_code CHECK (service_code ~ '^[0-9]{6}$'),
      CONSTRAINT ck_quotes_invoiced CHECK ((status = 'invoiced') = (invoice_id IS NOT NULL AND invoiced_at IS NOT NULL))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_quotes_number ON ${s}.quotes (tenant_id, environment, number)`,
    );
    await runner.query(
      `CREATE INDEX idx_quotes_tenant_status ON ${s}.quotes (tenant_id, environment, status, created_at)`,
    );
    await runner.query(
      `CREATE INDEX idx_quotes_company ON ${s}.quotes (company_id)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    await runner.query(`ALTER TABLE ${s}.quotes ENABLE ROW LEVEL SECURITY`);
    await runner.query(`ALTER TABLE ${s}.quotes FORCE ROW LEVEL SECURITY`);
    await runner.query(
      `CREATE POLICY tenant_isolation_policy ON ${s}.quotes USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE IF EXISTS ${this.schema(runner)}.quotes`);
  }
}
