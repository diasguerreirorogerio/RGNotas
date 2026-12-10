import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('product_stock_movements')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'product_stock_movements_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'product_stock_movements_company_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('ServiceFavoriteOrmEntity', ['productId'], ['id'], {
  name: 'product_stock_movements_product_id_fkey',
  onDelete: 'CASCADE',
})
@Check(
  'ck_product_stock_movements_kind',
  `kind IN ('sale', 'sale_reversal', 'purchase', 'adjustment')`,
)
@Index('idx_product_stock_movements_product', ['productId', 'createdAt'])
@Index('idx_product_stock_movements_tenant', ['tenantId'])
export class ProductStockMovementOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'product_id', type: 'uuid' }) productId!: string;
  @Column({ type: 'varchar', length: 20 }) kind!: string;
  /** Signed: a sale takes away, a purchase adds. */
  @Column({ type: 'numeric', precision: 15, scale: 4 }) quantity!: string;
  @Column({ name: 'balance_after', type: 'numeric', precision: 15, scale: 4 })
  balanceAfter!: string;
  @Column({ name: 'nfe_document_id', type: 'uuid', nullable: true })
  nfeDocumentId!: string | null;
  @Column({ name: 'n_item', type: 'smallint', nullable: true })
  nItem!: number | null;
  @Column({ type: 'varchar', length: 200, nullable: true }) note!:
    string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
