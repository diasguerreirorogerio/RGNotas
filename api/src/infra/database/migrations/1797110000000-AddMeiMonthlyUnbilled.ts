import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * What a MEI sold in a month without a note, by activity (commerce, industry and services): the
 * "sem documento fiscal" lines of the monthly report of gross revenue. One row per company and
 * month. Isolated per tenant.
 */
export class AddMeiMonthlyUnbilled1797110000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.mei_monthly_unbilled (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES ${s}.tenants(id) ON DELETE CASCADE,
      company_id uuid NOT NULL,
      year smallint NOT NULL,
      month smallint NOT NULL,
      commerce numeric(15,2) NOT NULL DEFAULT 0,
      industry numeric(15,2) NOT NULL DEFAULT 0,
      services numeric(15,2) NOT NULL DEFAULT 0,
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT fk_mei_monthly_unbilled_company FOREIGN KEY (company_id, tenant_id) REFERENCES ${s}.nfse_companies(id, tenant_id) ON DELETE CASCADE,
      CONSTRAINT ck_mei_monthly_unbilled_month CHECK (month BETWEEN 1 AND 12),
      CONSTRAINT ck_mei_monthly_unbilled_amounts CHECK (commerce >= 0 AND industry >= 0 AND services >= 0)
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_mei_monthly_unbilled_month ON ${s}.mei_monthly_unbilled (company_id, year, month)`,
    );
    await runner.query(
      `CREATE INDEX idx_mei_monthly_unbilled_tenant ON ${s}.mei_monthly_unbilled (tenant_id)`,
    );
    const system = "current_setting('app.system_context', true) = 'on'";
    const owner =
      "tenant_id::text = current_setting('app.current_tenant_id', true)";
    await runner.query(
      `ALTER TABLE ${s}.mei_monthly_unbilled ENABLE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `ALTER TABLE ${s}.mei_monthly_unbilled FORCE ROW LEVEL SECURITY`,
    );
    await runner.query(
      `CREATE POLICY tenant_isolation_policy ON ${s}.mei_monthly_unbilled USING (${owner} OR ${system}) WITH CHECK (${owner} OR ${system})`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `DROP TABLE IF EXISTS ${this.schema(runner)}.mei_monthly_unbilled`,
    );
  }
}
