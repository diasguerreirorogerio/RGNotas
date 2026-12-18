import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cost of one unit of a saved product (what the company paid the supplier, in reais), so the
 * catalog can show the margin and the stock can be valued at cost. Null = the cost is not known.
 */
export class AddProductCost1797010000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.service_favorites ADD COLUMN cost_price numeric(15,4)`,
    );
    await runner.query(
      `ALTER TABLE ${s}.service_favorites ADD CONSTRAINT ck_service_favorites_cost_price CHECK (cost_price IS NULL OR cost_price >= 0)`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.service_favorites DROP CONSTRAINT IF EXISTS ck_service_favorites_cost_price`,
    );
    await runner.query(
      `ALTER TABLE ${s}.service_favorites DROP COLUMN IF EXISTS cost_price`,
    );
  }
}
