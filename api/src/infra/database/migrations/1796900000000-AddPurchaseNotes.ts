import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The purchase notes the SEFAZ (Ambiente Nacional, NFeDistribuicaoDFe) has for a company: the
 * summary of each NF-e issued to its CNPJ, the full XML once the company asked for it (after the
 * "Ciência da Operação"), and when it went into the products. Plus, per company and environment, the
 * last NSU seen and when the SEFAZ allows the next query. Isolated per tenant.
 */
export class AddPurchaseNotes1796900000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.purchase_notes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      access_key varchar(44) NOT NULL,
      nsu varchar(15),
      issuer_tax_id varchar(14) NOT NULL,
      issuer_name varchar(200) NOT NULL,
      issued_at timestamptz,
      total_amount numeric(15,2) NOT NULL,
      status varchar(12) NOT NULL,
      full_xml text,
      awareness_sent_at timestamptz,
      awareness_protocol varchar(20),
      imported_at timestamptz,
      stock_added_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_purchase_notes_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_purchase_notes_status CHECK (status IN ('authorized', 'denied', 'cancelled'))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_purchase_notes_company_key ON ${s}.purchase_notes (company_id, environment, access_key)`,
    );
    await runner.query(
      `CREATE INDEX idx_purchase_notes_tenant_issued ON ${s}.purchase_notes (tenant_id, environment, company_id, issued_at)`,
    );
    await runner.query(`CREATE TABLE ${s}.purchase_note_sync_states (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      last_nsu varchar(15) NOT NULL DEFAULT '000000000000000',
      max_nsu varchar(15) NOT NULL DEFAULT '000000000000000',
      next_allowed_at timestamptz,
      auto_sync boolean NOT NULL DEFAULT false,
      last_synced_at timestamptz,
      last_result varchar(12),
      last_message varchar(300),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_purchase_note_sync_states_environment CHECK (environment IN ('test', 'live'))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_purchase_note_sync_states_company ON ${s}.purchase_note_sync_states (company_id, environment)`,
    );
    await runner.query(
      `CREATE INDEX idx_purchase_note_sync_states_due ON ${s}.purchase_note_sync_states (auto_sync, next_allowed_at)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    for (const table of ['purchase_notes', 'purchase_note_sync_states']) {
      await runner.query(`ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY`);
      await runner.query(`ALTER TABLE ${s}.${table} FORCE ROW LEVEL SECURITY`);
      await runner.query(
        `CREATE POLICY tenant_isolation_policy ON ${s}.${table} USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
      );
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP TABLE IF EXISTS ${s}.purchase_note_sync_states`);
    await runner.query(`DROP TABLE IF EXISTS ${s}.purchase_notes`);
  }
}
