import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Carteira: the salesperson who takes care of a customer in a company, and the visit days. */
@Entity('salesperson_customers')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'salesperson_customers_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'salesperson_customers_company_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('SalespersonOrmEntity', ['salespersonId'], ['id'], {
  name: 'salesperson_customers_salesperson_id_fkey',
  onDelete: 'CASCADE',
})
@Check(
  'ck_salesperson_customers_environment',
  `environment IN ('test', 'live')`,
)
@Check('ck_salesperson_customers_weekdays', `weekdays BETWEEN 0 AND 127`)
@Check('ck_salesperson_customers_position', `position >= 0`)
@Index('idx_salesperson_customers_salesperson', ['salespersonId'])
export class SalespersonCustomerOrmEntity {
  @PrimaryColumn({
    name: 'company_id',
    type: 'uuid',
    primaryKeyConstraintName: 'pk_salesperson_customers',
  })
  companyId!: string;
  @PrimaryColumn({
    name: 'tax_id',
    type: 'varchar',
    length: 14,
    primaryKeyConstraintName: 'pk_salesperson_customers',
  })
  taxId!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'salesperson_id', type: 'uuid' }) salespersonId!: string;
  @Column({ type: 'smallint', default: 0 }) weekdays!: number;
  @Column({ type: 'smallint', default: 0 }) position!: number;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/** A visit that ended without an order, and why. */
@Entity('salesperson_visits')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'salesperson_visits_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'salesperson_visits_company_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('SalespersonOrmEntity', ['salespersonId'], ['id'], {
  name: 'salesperson_visits_salesperson_id_fkey',
  onDelete: 'CASCADE',
})
@Check('ck_salesperson_visits_environment', `environment IN ('test', 'live')`)
@Check(
  'ck_salesperson_visits_outcome',
  `outcome IN ('stocked', 'price', 'competitor', 'no_money', 'absent', 'closed', 'other')`,
)
@Index('idx_salesperson_visits_salesperson', ['salespersonId', 'visitedAt'])
export class SalespersonVisitOrmEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_salesperson_visits',
  })
  id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ type: 'varchar', length: 10 }) environment!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'salesperson_id', type: 'uuid' }) salespersonId!: string;
  @Column({
    name: 'customer_tax_id',
    type: 'varchar',
    length: 14,
    nullable: true,
  })
  customerTaxId!: string | null;
  @Column({ name: 'customer_name', type: 'varchar', length: 300 })
  customerName!: string;
  @Column({ type: 'varchar', length: 12 }) outcome!: string;
  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;
  @Column({ name: 'visited_at', type: 'timestamptz' }) visitedAt!: Date;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

/** One small photo per product, for the catalog of the sales app. */
@Entity('product_photos')
@ForeignKey('ServiceFavoriteOrmEntity', ['productId'], ['id'], {
  name: 'product_photos_product_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'product_photos_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'product_photos_company_id_fkey',
  onDelete: 'CASCADE',
})
@Check(
  'ck_product_photos_mime',
  `mime IN ('image/jpeg', 'image/png', 'image/webp')`,
)
@Check('ck_product_photos_size', `octet_length(content) BETWEEN 1 AND 60000`)
@Index('idx_product_photos_company', ['companyId'])
export class ProductPhotoOrmEntity {
  @PrimaryColumn({
    name: 'product_id',
    type: 'uuid',
    primaryKeyConstraintName: 'pk_product_photos',
  })
  productId!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ type: 'varchar', length: 20 }) mime!: string;
  @Column({ type: 'bytea' }) content!: Buffer;
  @Column({ type: 'varchar', length: 16 }) version!: string;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
