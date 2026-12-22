import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fiado no balcão: a saved customer can get a credit limit and a number of days to pay, and the
 * NFC-e or NF-e paid with "crédito loja" (`tPag` 05) becomes an open receivable of that customer,
 * marked as store credit, with the customer's CPF/CNPJ to add up the balance.
 */
export class AddStoreCredit1797150000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `ALTER TABLE ${s}.customers ADD COLUMN credit_limit_cents bigint, ADD COLUMN credit_days smallint`,
    );
    await runner.query(
      `ALTER TABLE ${s}.customers ADD CONSTRAINT ck_customers_credit_limit CHECK (credit_limit_cents IS NULL OR credit_limit_cents >= 0)`,
    );
    await runner.query(
      `ALTER TABLE ${s}.customers ADD CONSTRAINT ck_customers_credit_days CHECK (credit_days IS NULL OR credit_days BETWEEN 1 AND 365)`,
    );
    await runner.query(
      `ALTER TABLE ${s}.invoice_receivables ADD COLUMN customer_tax_id varchar(14), ADD COLUMN store_credit boolean NOT NULL DEFAULT false`,
    );
    await runner.query(
      `CREATE INDEX idx_invoice_receivables_store_credit ON ${s}.invoice_receivables (tenant_id, environment, customer_tax_id, status) WHERE store_credit`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(
      `DROP INDEX IF EXISTS ${s}.idx_invoice_receivables_store_credit`,
    );
    await runner.query(
      `ALTER TABLE ${s}.invoice_receivables DROP COLUMN IF EXISTS store_credit, DROP COLUMN IF EXISTS customer_tax_id`,
    );
    await runner.query(
      `ALTER TABLE ${s}.customers DROP CONSTRAINT IF EXISTS ck_customers_credit_days, DROP CONSTRAINT IF EXISTS ck_customers_credit_limit, DROP COLUMN IF EXISTS credit_days, DROP COLUMN IF EXISTS credit_limit_cents`,
    );
  }
}
