import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Simple stock of the saved products: the quantity on hand (null = the product is not tracked) and
 * the minimum that raises the low-stock alert, plus every movement (sale, sale undone, purchase,
 * adjustment) with the balance after it. Isolated per tenant, like the products.
 */
export class AddProductStock1796000000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.service_favorites ADD COLUMN stock_quantity numeric(15,4), ADD COLUMN stock_min numeric(15,4)`,
    );
    await runner.query(
      `ALTER TABLE ${s}.service_favorites ADD CONSTRAINT ck_service_favorites_stock_min CHECK (stock_min IS NULL OR stock_min >= 0)`,
    );
    await runner.query(`CREATE TABLE ${s}.product_stock_movements (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      product_id uuid NOT NULL REFERENCES ${s}.service_favorites(id) ON DELETE CASCADE,
      kind varchar(20) NOT NULL,
      quantity numeric(15,4) NOT NULL,
      balance_after numeric(15,4) NOT NULL,
      nfe_document_id uuid,
      n_item smallint,
      note varchar(200),
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_product_stock_movements_kind CHECK (kind IN ('sale', 'sale_reversal', 'purchase', 'adjustment'))
    )`);
    await runner.query(
      `CREATE INDEX idx_product_stock_movements_product ON ${s}.product_stock_movements (product_id, created_at DESC)`,
    );
    await runner.query(
      `CREATE INDEX idx_product_stock_movements_document ON ${s}.product_stock_movements (nfe_document_id) WHERE nfe_document_id IS NOT NULL`,
    );
    await runner.query(
      `CREATE INDEX idx_product_stock_movements_tenant ON ${s}.product_stock_movements (tenant_id)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    await runner.query(
      `ALTER TABLE ${s}.product_stock_movements ENABLE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `ALTER TABLE ${s}.product_stock_movements FORCE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `CREATE POLICY tenant_isolation_policy ON ${s}.product_stock_movements USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP TABLE IF EXISTS ${s}.product_stock_movements`);
    await runner.query(
      `ALTER TABLE ${s}.service_favorites DROP CONSTRAINT IF EXISTS ck_service_favorites_stock_min, DROP COLUMN IF EXISTS stock_min, DROP COLUMN IF EXISTS stock_quantity`,
    );
  }
}
