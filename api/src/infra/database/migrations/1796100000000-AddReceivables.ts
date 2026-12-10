import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Charging the customer of a note: the Pix account of the workspace (the Woovi App ID, encrypted,
 * and the hash of the token of the webhook registered on it) and what each note has to receive,
 * with the Pix charge created for it. One open receivable per note. Isolated per tenant.
 */
export class AddReceivables1796100000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.tenant_pix_accounts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      provider varchar(20) NOT NULL DEFAULT 'woovi',
      app_id_encrypted text NOT NULL,
      webhook_token_hash varchar(64) NOT NULL,
      webhook_ready boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_tenant_pix_accounts_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_tenant_pix_accounts_provider CHECK (provider IN ('woovi'))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_tenant_pix_accounts_tenant_env ON ${s}.tenant_pix_accounts (tenant_id, environment)`,
    );
    await runner.query(`CREATE TABLE ${s}.invoice_receivables (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      document_type varchar(10) NOT NULL,
      document_id uuid NOT NULL,
      document_number varchar(20),
      amount_cents bigint NOT NULL,
      due_date date NOT NULL,
      status varchar(12) NOT NULL DEFAULT 'open',
      paid_at timestamptz,
      paid_via varchar(10),
      customer_name varchar(200),
      customer_email varchar(254),
      pix_correlation_id varchar(80),
      pix_br_code text,
      pix_qr_code_image text,
      pix_payment_link text,
      pix_expires_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_invoice_receivables_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_invoice_receivables_document_type CHECK (document_type IN ('nfse', 'nfe', 'nfce')),
      CONSTRAINT ck_invoice_receivables_amount CHECK (amount_cents > 0),
      CONSTRAINT ck_invoice_receivables_status CHECK (status IN ('open', 'paid', 'cancelled')),
      CONSTRAINT ck_invoice_receivables_paid CHECK ((status = 'paid') = (paid_at IS NOT NULL)),
      CONSTRAINT ck_invoice_receivables_paid_via CHECK (paid_via IS NULL OR paid_via IN ('pix', 'manual'))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_invoice_receivables_open_document ON ${s}.invoice_receivables (tenant_id, document_type, document_id) WHERE status = 'open'`,
    );
    await runner.query(
      `CREATE UNIQUE INDEX uq_invoice_receivables_pix_correlation ON ${s}.invoice_receivables (pix_correlation_id) WHERE pix_correlation_id IS NOT NULL`,
    );
    await runner.query(
      `CREATE INDEX idx_invoice_receivables_tenant_due ON ${s}.invoice_receivables (tenant_id, environment, status, due_date)`,
    );
    await runner.query(
      `CREATE INDEX idx_invoice_receivables_document ON ${s}.invoice_receivables (document_id)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    for (const table of ['tenant_pix_accounts', 'invoice_receivables']) {
      await runner.query(`ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY`);
      await runner.query(`ALTER TABLE ${s}.${table} FORCE ROW LEVEL SECURITY`);
      await runner.query(
        `CREATE POLICY tenant_isolation_policy ON ${s}.${table} USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
      );
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP TABLE IF EXISTS ${s}.invoice_receivables`);
    await runner.query(`DROP TABLE IF EXISTS ${s}.tenant_pix_accounts`);
  }
}
