import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pedidos de produtos: what a customer ordered (products and quantities) before the NF-e or the
 * NFC-e. An order keeps the customer and the items as the note forms take them, and the note it
 * became. Numbered per workspace and environment. Isolated per tenant.
 */
export class AddProductOrders1797140000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.product_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      number integer NOT NULL,
      customer jsonb NOT NULL,
      items jsonb NOT NULL,
      total_cents bigint NOT NULL,
      notes text,
      delivery_date date,
      status varchar(12) NOT NULL DEFAULT 'open',
      nfe_document_id uuid,
      invoiced_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_product_orders_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_product_orders_status CHECK (status IN ('open', 'accepted', 'declined', 'invoiced')),
      CONSTRAINT ck_product_orders_total CHECK (total_cents >= 0),
      CONSTRAINT ck_product_orders_invoiced CHECK ((status = 'invoiced') = (nfe_document_id IS NOT NULL AND invoiced_at IS NOT NULL))
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_product_orders_number ON ${s}.product_orders (tenant_id, environment, number)`,
    );
    await runner.query(
      `CREATE INDEX idx_product_orders_tenant_status ON ${s}.product_orders (tenant_id, environment, status, created_at)`,
    );
    await runner.query(
      `CREATE INDEX idx_product_orders_company ON ${s}.product_orders (company_id)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    await runner.query(
      `ALTER TABLE ${s}.product_orders ENABLE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `ALTER TABLE ${s}.product_orders FORCE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `CREATE POLICY tenant_isolation_policy ON ${s}.product_orders USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP TABLE IF EXISTS ${s}.product_orders`);
  }
}
