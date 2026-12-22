import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Size/colour grid and kits of the saved products.
 *
 * A variation is an ordinary product (its own code, GTIN, price and stock) that points to the product
 * it came from and keeps its label ("M Azul"), so the NF-e, the NFC-e and the stock keep working on
 * it unchanged. A kit lists the products it is made of; selling the kit takes each of them out of
 * the stock. Isolated per tenant, like the products.
 */
export class AddProductVariantsAndKits1797130000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.service_favorites ADD COLUMN variant_of uuid, ADD COLUMN variant varchar(60)`,
    );
    await runner.query(
      `ALTER TABLE ${s}.service_favorites ADD CONSTRAINT service_favorites_variant_of_fkey FOREIGN KEY (variant_of) REFERENCES ${s}.service_favorites(id) ON DELETE SET NULL`,
    );
    await runner.query(
      `CREATE INDEX idx_service_favorites_variant_of ON ${s}.service_favorites (variant_of) WHERE variant_of IS NOT NULL`,
    );
    await runner.query(`CREATE TABLE ${s}.product_kit_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      kit_id uuid NOT NULL REFERENCES ${s}.service_favorites(id) ON DELETE CASCADE,
      component_id uuid NOT NULL REFERENCES ${s}.service_favorites(id) ON DELETE CASCADE,
      quantity numeric(15,4) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT uq_product_kit_items_component UNIQUE (kit_id, component_id),
      CONSTRAINT ck_product_kit_items_quantity CHECK (quantity > 0),
      CONSTRAINT ck_product_kit_items_self CHECK (kit_id <> component_id)
    )`);
    await runner.query(
      `CREATE INDEX idx_product_kit_items_component ON ${s}.product_kit_items (component_id)`,
    );
    await runner.query(
      `CREATE INDEX idx_product_kit_items_tenant ON ${s}.product_kit_items (tenant_id)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    await runner.query(
      `ALTER TABLE ${s}.product_kit_items ENABLE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `ALTER TABLE ${s}.product_kit_items FORCE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `CREATE POLICY tenant_isolation_policy ON ${s}.product_kit_items USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`DROP TABLE IF EXISTS ${s}.product_kit_items`);
    await runner.query(
      `DROP INDEX IF EXISTS ${s}.idx_service_favorites_variant_of`,
    );
    await runner.query(
      `ALTER TABLE ${s}.service_favorites DROP CONSTRAINT IF EXISTS service_favorites_variant_of_fkey, DROP COLUMN IF EXISTS variant, DROP COLUMN IF EXISTS variant_of`,
    );
  }
}
