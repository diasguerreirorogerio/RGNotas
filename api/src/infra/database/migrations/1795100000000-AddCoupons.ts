import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Coupons made in Admin → Cupons: a discount on the first payment of a plan. Each account uses a
 * coupon once (`coupon_redemptions`, written when the payment is confirmed); the payment keeps
 * which coupon it used and how much it took off.
 */
export class AddCoupons1795100000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`CREATE TABLE ${s}.coupons (
      id uuid PRIMARY KEY,
      code varchar(30) NOT NULL,
      description varchar(200),
      percent_off integer,
      amount_off_cents integer,
      plan_slugs text[] NOT NULL DEFAULT '{}',
      cycles varchar(10) NOT NULL DEFAULT 'any',
      max_redemptions integer,
      expires_at timestamptz,
      active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_coupons_discount CHECK (("percent_off" IS NULL) <> ("amount_off_cents" IS NULL)),
      CONSTRAINT ck_coupons_percent CHECK ("percent_off" IS NULL OR ("percent_off" BETWEEN 1 AND 90)),
      CONSTRAINT ck_coupons_amount CHECK ("amount_off_cents" IS NULL OR "amount_off_cents" > 0),
      CONSTRAINT ck_coupons_cycles CHECK ("cycles" IN ('any', 'monthly', 'annual')),
      CONSTRAINT ck_coupons_max CHECK ("max_redemptions" IS NULL OR "max_redemptions" > 0)
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_coupons_code ON ${s}.coupons (code)`,
    );
    await runner.query(`CREATE TABLE ${s}.coupon_redemptions (
      id uuid PRIMARY KEY,
      coupon_id uuid NOT NULL CONSTRAINT fk_coupon_redemptions_coupon REFERENCES ${s}.coupons(id) ON DELETE RESTRICT,
      tenant_id uuid NOT NULL,
      payment_intent_id uuid,
      discount_cents integer NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX uq_coupon_redemptions_tenant ON ${s}.coupon_redemptions (coupon_id, tenant_id)`,
    );
    await runner.query(`ALTER TABLE ${s}.payment_intents
      ADD COLUMN coupon_id uuid,
      ADD COLUMN discount_cents integer`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.payment_intents
      DROP COLUMN discount_cents,
      DROP COLUMN coupon_id`);
    await runner.query(`DROP TABLE ${s}.coupon_redemptions`);
    await runner.query(`DROP TABLE ${s}.coupons`);
  }
}
