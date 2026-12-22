import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Força de venda (RG Vendas): the salesperson's app access, discount limit and monthly goal; who sold
 * an order, how it is paid and the reference that keeps it from being created twice; each
 * salesperson's customers and visit days; the visits without a sale; and the product photos of the
 * catalog. The new tables are isolated per tenant.
 */
export class AddFieldSales1797240000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.salespeople
      ADD COLUMN member_email varchar(254),
      ADD COLUMN max_discount_percent numeric(5,2),
      ADD COLUMN monthly_goal_cents bigint,
      ADD CONSTRAINT ck_salespeople_max_discount CHECK (max_discount_percent IS NULL OR (max_discount_percent >= 0 AND max_discount_percent <= 100)),
      ADD CONSTRAINT ck_salespeople_monthly_goal CHECK (monthly_goal_cents IS NULL OR monthly_goal_cents >= 0)`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_salespeople_member_email ON ${s}.salespeople (tenant_id, environment, company_id, member_email) WHERE member_email IS NOT NULL`,
    );
    await runner.query(`ALTER TABLE ${s}.product_orders
      ADD COLUMN salesperson_id uuid,
      ADD COLUMN payment_terms varchar(60),
      ADD COLUMN external_ref varchar(40),
      ADD CONSTRAINT product_orders_salesperson_id_fkey FOREIGN KEY (salesperson_id) REFERENCES ${s}.salespeople(id) ON DELETE SET NULL`);
    await runner.query(
      `CREATE INDEX idx_product_orders_salesperson ON ${s}.product_orders (salesperson_id, created_at)`,
    );
    await runner.query(
      `CREATE UNIQUE INDEX uq_product_orders_external_ref ON ${s}.product_orders (tenant_id, environment, external_ref) WHERE external_ref IS NOT NULL`,
    );
    await runner.query(
      `ALTER TABLE ${s}.customers ADD COLUMN phone varchar(20)`,
    );
    await runner.query(`CREATE TABLE ${s}.salesperson_customers (
      company_id uuid NOT NULL,
      tax_id varchar(14) NOT NULL,
      tenant_id uuid NOT NULL,
      environment varchar(10) NOT NULL,
      salesperson_id uuid NOT NULL,
      weekdays smallint NOT NULL DEFAULT 0,
      position smallint NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT pk_salesperson_customers PRIMARY KEY (company_id, tax_id),
      CONSTRAINT salesperson_customers_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      CONSTRAINT salesperson_customers_company_id_fkey FOREIGN KEY (company_id) REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      CONSTRAINT salesperson_customers_salesperson_id_fkey FOREIGN KEY (salesperson_id) REFERENCES ${s}.salespeople(id) ON DELETE CASCADE,
      CONSTRAINT ck_salesperson_customers_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_salesperson_customers_weekdays CHECK (weekdays BETWEEN 0 AND 127),
      CONSTRAINT ck_salesperson_customers_position CHECK (position >= 0)
    )`);
    await runner.query(
      `CREATE INDEX idx_salesperson_customers_salesperson ON ${s}.salesperson_customers (salesperson_id)`,
    );
    await runner.query(`CREATE TABLE ${s}.salesperson_visits (
      id uuid NOT NULL,
      tenant_id uuid NOT NULL,
      environment varchar(10) NOT NULL,
      company_id uuid NOT NULL,
      salesperson_id uuid NOT NULL,
      customer_tax_id varchar(14),
      customer_name varchar(300) NOT NULL,
      outcome varchar(12) NOT NULL,
      note varchar(300),
      visited_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT pk_salesperson_visits PRIMARY KEY (id),
      CONSTRAINT salesperson_visits_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      CONSTRAINT salesperson_visits_company_id_fkey FOREIGN KEY (company_id) REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      CONSTRAINT salesperson_visits_salesperson_id_fkey FOREIGN KEY (salesperson_id) REFERENCES ${s}.salespeople(id) ON DELETE CASCADE,
      CONSTRAINT ck_salesperson_visits_environment CHECK (environment IN ('test', 'live')),
      CONSTRAINT ck_salesperson_visits_outcome CHECK (outcome IN ('stocked', 'price', 'competitor', 'no_money', 'absent', 'closed', 'other'))
    )`);
    await runner.query(
      `CREATE INDEX idx_salesperson_visits_salesperson ON ${s}.salesperson_visits (salesperson_id, visited_at)`,
    );
    await runner.query(`CREATE TABLE ${s}.product_photos (
      product_id uuid NOT NULL,
      tenant_id uuid NOT NULL,
      company_id uuid NOT NULL,
      mime varchar(20) NOT NULL,
      content bytea NOT NULL,
      version varchar(16) NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT pk_product_photos PRIMARY KEY (product_id),
      CONSTRAINT product_photos_product_id_fkey FOREIGN KEY (product_id) REFERENCES ${s}.service_favorites(id) ON DELETE CASCADE,
      CONSTRAINT product_photos_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      CONSTRAINT product_photos_company_id_fkey FOREIGN KEY (company_id) REFERENCES ${s}.nfse_companies(id) ON DELETE CASCADE,
      CONSTRAINT ck_product_photos_mime CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
      CONSTRAINT ck_product_photos_size CHECK (octet_length(content) BETWEEN 1 AND 60000)
    )`);
    await runner.query(
      `CREATE INDEX idx_product_photos_company ON ${s}.product_photos (company_id)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    for (const table of [
      'salesperson_customers',
      'salesperson_visits',
      'product_photos',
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
      'product_photos',
      'salesperson_visits',
      'salesperson_customers',
    ])
      await runner.query(`DROP TABLE IF EXISTS ${s}.${table}`);
    await runner.query(
      `ALTER TABLE ${s}.customers DROP COLUMN IF EXISTS phone`,
    );
    await runner.query(
      `DROP INDEX IF EXISTS ${s}.idx_product_orders_salesperson`,
    );
    await runner.query(`ALTER TABLE ${s}.product_orders
      DROP COLUMN IF EXISTS salesperson_id,
      DROP COLUMN IF EXISTS payment_terms,
      DROP COLUMN IF EXISTS external_ref`);
    await runner.query(`ALTER TABLE ${s}.salespeople
      DROP COLUMN IF EXISTS member_email,
      DROP COLUMN IF EXISTS max_discount_percent,
      DROP COLUMN IF EXISTS monthly_goal_cents`);
  }
}
