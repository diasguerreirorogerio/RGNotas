import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Caixa por operador: one person opens the register of a company with a float, records
 * withdrawals (sangria) and supplies (reforço), and closes it counting the cash. The NFC-e of
 * the quick sale are tied to the open register. Isolated per tenant.
 */
export class AddCashSessions1797020000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.cash_sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      operator_id uuid NOT NULL,
      operator_name varchar(200) NOT NULL,
      opened_at timestamptz NOT NULL DEFAULT now(),
      opening_float numeric(12,2) NOT NULL,
      closed_at timestamptz,
      closed_by_name varchar(200),
      counted_cash numeric(12,2),
      expected_cash numeric(12,2),
      note text,
      CONSTRAINT ck_cash_sessions_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_cash_sessions_float CHECK (opening_float >= 0),
      CONSTRAINT ck_cash_sessions_closed CHECK ((closed_at IS NULL) = (counted_cash IS NULL AND expected_cash IS NULL AND closed_by_name IS NULL))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_cash_sessions_open ON ${s}.cash_sessions (tenant_id, environment, company_id, operator_id) WHERE closed_at IS NULL`,
    );
    await runner.query(
      `CREATE INDEX idx_cash_sessions_company ON ${s}.cash_sessions (company_id, opened_at)`,
    );
    await runner.query(`CREATE TABLE ${s}.cash_session_movements (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      session_id uuid NOT NULL REFERENCES ${s}.cash_sessions(id) ON DELETE CASCADE,
      kind varchar(10) NOT NULL,
      amount numeric(12,2) NOT NULL,
      note varchar(200),
      user_name varchar(200) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_cash_session_movements_kind CHECK (kind IN ('withdrawal', 'supply')),
      CONSTRAINT ck_cash_session_movements_amount CHECK (amount > 0)
    )`);
    await runner.query(
      `CREATE INDEX idx_cash_session_movements_session ON ${s}.cash_session_movements (session_id, created_at)`,
    );
    await runner.query(`CREATE TABLE ${s}.cash_session_notes (
      session_id uuid NOT NULL REFERENCES ${s}.cash_sessions(id) ON DELETE CASCADE,
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      nfe_document_id uuid NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT pk_cash_session_notes PRIMARY KEY (session_id, nfe_document_id)
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_cash_session_notes_document ON ${s}.cash_session_notes (nfe_document_id)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    for (const table of [
      'cash_sessions',
      'cash_session_movements',
      'cash_session_notes',
    ]) {
      await runner.query(`ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY`);
      await runner.query(`ALTER TABLE ${s}.${table} FORCE ROW LEVEL SECURITY`);
      await runner.query(
        `CREATE POLICY tenant_isolation_policy ON ${s}.${table} USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
      );
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP TABLE IF EXISTS ${s}.cash_session_notes`);
    await runner.query(`DROP TABLE IF EXISTS ${s}.cash_session_movements`);
    await runner.query(`DROP TABLE IF EXISTS ${s}.cash_sessions`);
  }
}
