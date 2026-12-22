import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

/** One product a kit is made of, and how many of it go in one kit. */
@Entity('product_kit_items')
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'product_kit_items_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('CompanyOrmEntity', ['companyId'], ['id'], {
  name: 'product_kit_items_company_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('ServiceFavoriteOrmEntity', ['kitId'], ['id'], {
  name: 'product_kit_items_kit_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('ServiceFavoriteOrmEntity', ['componentId'], ['id'], {
  name: 'product_kit_items_component_id_fkey',
  onDelete: 'CASCADE',
})
@Unique('uq_product_kit_items_component', ['kitId', 'componentId'])
@Check('ck_product_kit_items_quantity', `quantity > 0`)
@Check('ck_product_kit_items_self', `kit_id <> component_id`)
@Index('idx_product_kit_items_component', ['componentId'])
@Index('idx_product_kit_items_tenant', ['tenantId'])
export class ProductKitItemOrmEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ name: 'company_id', type: 'uuid' }) companyId!: string;
  @Column({ name: 'kit_id', type: 'uuid' }) kitId!: string;
  @Column({ name: 'component_id', type: 'uuid' }) componentId!: string;
  @Column({ type: 'numeric', precision: 15, scale: 4 }) quantity!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
