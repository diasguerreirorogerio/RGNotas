import {
  Check,
  Column,
  Entity,
  ForeignKey,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Atacado and promotional price of one product. */
@Entity('product_price_rules')
@ForeignKey('ServiceFavoriteOrmEntity', ['productId'], ['id'], {
  name: 'product_price_rules_product_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'product_price_rules_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'product_price_rules_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check(
  'ck_product_price_rules_wholesale',
  `(wholesale_price IS NULL) = (wholesale_min_quantity IS NULL) AND (wholesale_price IS NULL OR (wholesale_price >= 0 AND wholesale_min_quantity > 0))`,
)
@Check(
  'ck_product_price_rules_promo',
  `(promo_price IS NULL) = (promo_starts_on IS NULL) AND (promo_price IS NULL) = (promo_ends_on IS NULL) AND (promo_price IS NULL OR (promo_price >= 0 AND promo_ends_on >= promo_starts_on))`,
)
@Index('idx_product_price_rules_company', ['tenantId', 'companyId'])
export class ProductPriceRuleOrmEntity {
  @PrimaryColumn({
    name: 'product_id',
    type: 'uuid',
    primaryKeyConstraintName: 'pk_product_price_rules',
  })
  productId!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({
    name: 'wholesale_price',
    type: 'numeric',
    precision: 15,
    scale: 4,
    nullable: true,
  })
  wholesalePrice!: string | null;
  @Column({
    name: 'wholesale_min_quantity',
    type: 'numeric',
    precision: 15,
    scale: 4,
    nullable: true,
  })
  wholesaleMinQuantity!: string | null;
  @Column({
    name: 'promo_price',
    type: 'numeric',
    precision: 15,
    scale: 4,
    nullable: true,
  })
  promoPrice!: string | null;
  @Column({ name: 'promo_starts_on', type: 'date', nullable: true })
  promoStartsOn!: string | null;
  @Column({ name: 'promo_ends_on', type: 'date', nullable: true })
  promoEndsOn!: string | null;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
