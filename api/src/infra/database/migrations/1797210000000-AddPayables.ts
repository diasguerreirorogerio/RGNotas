import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Contas a pagar: what the company owes its suppliers, read from the installments (`cobr/dup`) of the
 * purchase notes that have the full XML, or typed by hand. One row per installment; the same
 * installment of the same note is never created twice. Isolated per tenant.
 */
export class AddPayables1797210000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.payables (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      purchase_note_id uuid REFERENCES ${s}.purchase_notes(id) ON DELETE SET NULL,
      installment varchar(60),
      supplier_tax_id varchar(14),
      supplier_name varchar(120) NOT NULL,
      description varchar(200),
      due_date date NOT NULL,
      amount numeric(15,2) NOT NULL,
      status varchar(10) NOT NULL DEFAULT 'open',
      paid_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_payables_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_payables_status CHECK (status IN ('open', 'paid', 'cancelled')),
      CONSTRAINT ck_payables_amount CHECK (amount > 0)
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_payables_installment ON ${s}.payables (purchase_note_id, installment) WHERE purchase_note_id IS NOT NULL`,
    );
    await runner.query(
      `CREATE INDEX idx_payables_company_due ON ${s}.payables (tenant_id, environment, company_id, due_date)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    await runner.query(`ALTER TABLE ${s}.payables ENABLE ROW LEVEL SECURITY`);
    await runner.query(`ALTER TABLE ${s}.payables FORCE ROW LEVEL SECURITY`);
    await runner.query(
      `CREATE POLICY tenant_isolation_policy ON ${s}.payables USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE IF EXISTS ${this.schema(runner)}.payables`);
  }
}
