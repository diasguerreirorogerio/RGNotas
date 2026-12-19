import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CT-e de frete: the CT-e the Ambiente Nacional distributes to the company (as taker, sender,
 * recipient, shipper or receiver), their events, and where the reading by NSU stopped. Read by
 * the CT-e distribution (NT 2015.002), on the person's click or once an hour when the company turns
 * the automatic search on. Isolated per tenant.
 */
export class AddFreightNotes1797100000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.freight_notes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      access_key varchar(44) NOT NULL,
      nsu varchar(15),
      number varchar(9) NOT NULL,
      series varchar(3) NOT NULL,
      issuer_tax_id varchar(14) NOT NULL,
      issuer_name varchar(200) NOT NULL,
      issued_at timestamptz,
      amount numeric(15,2) NOT NULL DEFAULT 0,
      taker_role varchar(10),
      taker_tax_id varchar(14),
      origin varchar(120),
      destination varchar(120),
      protocol varchar(64),
      status varchar(12) NOT NULL DEFAULT 'authorized',
      xml text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_freight_notes_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_freight_notes_status CHECK (status IN ('authorized', 'cancelled'))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_freight_notes_key ON ${s}.freight_notes (company_id, environment, access_key)`,
    );
    await runner.query(
      `CREATE INDEX idx_freight_notes_tenant_issued ON ${s}.freight_notes (tenant_id, environment, company_id, issued_at)`,
    );
    await runner.query(`CREATE TABLE ${s}.freight_note_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      access_key varchar(44) NOT NULL,
      nsu varchar(15),
      event_type varchar(6) NOT NULL,
      sequence smallint NOT NULL,
      occurred_at timestamptz,
      description varchar(120) NOT NULL,
      protocol varchar(64),
      xml text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_freight_note_events_environment CHECK (environment IN ('test', 'live'))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_freight_note_events_event ON ${s}.freight_note_events (company_id, environment, access_key, event_type, sequence)`,
    );
    await runner.query(
      `CREATE INDEX idx_freight_note_events_tenant_occurred ON ${s}.freight_note_events (tenant_id, environment, company_id, occurred_at)`,
    );
    await runner.query(`CREATE TABLE ${s}.freight_note_sync_states (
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
      CONSTRAINT ck_freight_note_sync_states_environment CHECK (environment IN ('test', 'live'))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_freight_note_sync_states_company ON ${s}.freight_note_sync_states (company_id, environment)`,
    );
    await runner.query(
      `CREATE INDEX idx_freight_note_sync_states_due ON ${s}.freight_note_sync_states (auto_sync, next_allowed_at)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    for (const table of [
      'freight_notes',
      'freight_note_events',
      'freight_note_sync_states',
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
    for (const table of [
      'freight_note_sync_states',
      'freight_note_events',
      'freight_notes',
    ])
      await runner.query(`DROP TABLE IF EXISTS ${s}.${table}`);
  }
}
