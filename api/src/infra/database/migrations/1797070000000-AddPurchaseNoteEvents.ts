import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Every event the SEFAZ distributes for the NF-e issued to a company (cancelamento, carta de
 * correção, comprovante de entrega, eventos da reforma...), with its XML. Until now only the
 * cancellation was read, to mark the note. One row per key, type and sequence; tied to the note by
 * its key, because an event can arrive before the note. Isolated per tenant.
 */
export class AddPurchaseNoteEvents1797070000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.purchase_note_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      access_key varchar(44) NOT NULL,
      nsu varchar(15),
      event_type varchar(6) NOT NULL,
      sequence smallint NOT NULL,
      occurred_at timestamptz,
      registered_at timestamptz,
      author_tax_id varchar(14),
      author_organ varchar(2),
      description varchar(120) NOT NULL,
      detail text,
      protocol varchar(64),
      "full" boolean NOT NULL DEFAULT false,
      xml text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_purchase_note_events_environment CHECK (environment IN ('test', 'live'))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_purchase_note_events_event ON ${s}.purchase_note_events (company_id, environment, access_key, event_type, sequence)`,
    );
    await runner.query(
      `CREATE INDEX idx_purchase_note_events_tenant_occurred ON ${s}.purchase_note_events (tenant_id, environment, company_id, occurred_at)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    await runner.query(
      `ALTER TABLE ${s}.purchase_note_events ENABLE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `ALTER TABLE ${s}.purchase_note_events FORCE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `CREATE POLICY tenant_isolation_policy ON ${s}.purchase_note_events USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `DROP TABLE IF EXISTS ${this.schema(runner)}.purchase_note_events`,
    );
  }
}
