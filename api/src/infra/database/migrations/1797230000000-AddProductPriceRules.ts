import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Preço de atacado e promoção: one row per product with a lower price from a quantity on (atacado)
 * and/or a promotional price between two days. Each pair or trio is all set or all empty. Isolated
 * per tenant.
 */
export class AddProductPriceRules1797230000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.product_price_rules (
      product_id uuid NOT NULL REFERENCES ${s}.service_favorites(id) ON DELETE CASCADE,
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      company_id uuid NOT NULL REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      wholesale_price numeric(15,4),
      wholesale_min_quantity numeric(15,4),
      promo_price numeric(15,4),
      promo_starts_on date,
      promo_ends_on date,
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT pk_product_price_rules PRIMARY KEY (product_id),
      CONSTRAINT ck_product_price_rules_wholesale CHECK ((wholesale_price IS NULL) = (wholesale_min_quantity IS NULL) AND (wholesale_price IS NULL OR (wholesale_price >= 0 AND wholesale_min_quantity > 0))),
      CONSTRAINT ck_product_price_rules_promo CHECK ((promo_price IS NULL) = (promo_starts_on IS NULL) AND (promo_price IS NULL) = (promo_ends_on IS NULL) AND (promo_price IS NULL OR (promo_price >= 0 AND promo_ends_on >= promo_starts_on)))
    )`);
    await runner.query(
      `CREATE INDEX idx_product_price_rules_company ON ${s}.product_price_rules (tenant_id, company_id)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    await runner.query(
      `ALTER TABLE ${s}.product_price_rules ENABLE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `ALTER TABLE ${s}.product_price_rules FORCE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `CREATE POLICY tenant_isolation_policy ON ${s}.product_price_rules USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `DROP TABLE IF EXISTS ${this.schema(runner)}.product_price_rules`,
    );
  }
}
