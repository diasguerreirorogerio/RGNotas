import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Loja virtual: a company's Nuvemshop store, whose paid orders arrive by webhook and wait, already
 * turned into the items and customer of an NF-e, for the person to issue the note. The store's
 * access token and the app secret that signs the webhooks are kept encrypted. Isolated per tenant.
 */
export class AddOnlineStore1797160000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.online_store_connections (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      platform varchar(20) NOT NULL,
      public_id varchar(40) NOT NULL,
      store_id varchar(20) NOT NULL,
      access_token_enc text NOT NULL,
      app_secret_enc text NOT NULL,
      last_event_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_online_store_connections_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_online_store_connections_platform CHECK (platform IN ('nuvemshop'))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_online_store_connections_public ON ${s}.online_store_connections (public_id)`,
    );
    await runner.query(
      `CREATE UNIQUE INDEX uq_online_store_connections_company ON ${s}.online_store_connections (tenant_id, environment, company_id, platform)`,
    );
    await runner.query(`CREATE TABLE ${s}.online_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      connection_id uuid NOT NULL REFERENCES ${s}.online_store_connections(id) ON DELETE CASCADE,
      external_id varchar(40) NOT NULL,
      external_number varchar(40),
      status varchar(12) NOT NULL DEFAULT 'pending',
      customer jsonb NOT NULL,
      items jsonb NOT NULL,
      shipping_cents bigint NOT NULL DEFAULT 0,
      discount_cents bigint NOT NULL DEFAULT 0,
      total_cents bigint NOT NULL,
      nfe_document_id uuid,
      paid_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_online_orders_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_online_orders_status CHECK (status IN ('pending', 'invoiced', 'ignored')),
      CONSTRAINT ck_online_orders_invoiced CHECK ((status = 'invoiced') = (nfe_document_id IS NOT NULL))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_online_orders_external ON ${s}.online_orders (connection_id, external_id)`,
    );
    await runner.query(
      `CREATE INDEX idx_online_orders_tenant_status ON ${s}.online_orders (tenant_id, environment, status, created_at)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    for (const table of ['online_store_connections', 'online_orders']) {
      await runner.query(`ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY`);
      await runner.query(`ALTER TABLE ${s}.${table} FORCE ROW LEVEL SECURITY`);
      await runner.query(
        `CREATE POLICY tenant_isolation_policy ON ${s}.${table} USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
      );
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP TABLE IF EXISTS ${s}.online_orders`);
    await runner.query(`DROP TABLE IF EXISTS ${s}.online_store_connections`);
  }
}
