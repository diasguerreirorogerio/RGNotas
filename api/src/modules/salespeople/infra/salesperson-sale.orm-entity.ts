import {
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryColumn,
} from 'typeorm';

/** A note (NFC-e or NF-e) sold by a salesperson; one salesperson per note. */
@Entity('salesperson_sales')
@ForeignKey('NfeDocumentOrmEntity', ['nfeDocumentId'], ['id'], {
  name: 'salesperson_sales_nfe_document_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('TenantOrmEntity', ['tenantId'], ['id'], {
  name: 'salesperson_sales_tenant_id_fkey',
  onDelete: 'CASCADE',
})
@ForeignKey('SalespersonOrmEntity', ['salespersonId'], ['id'], {
  name: 'salesperson_sales_salesperson_id_fkey',
  onDelete: 'CASCADE',
})
@Index('idx_salesperson_sales_salesperson', ['salespersonId'])
export class SalespersonSaleOrmEntity {
  @PrimaryColumn({
    name: 'nfe_document_id',
    type: 'uuid',
    primaryKeyConstraintName: 'pk_salesperson_sales',
  })
  nfeDocumentId!: string;
  @Column({ name: 'tenant_id', type: 'uuid' }) tenantId!: string;
  @Column({ name: 'salesperson_id', type: 'uuid' }) salespersonId!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
