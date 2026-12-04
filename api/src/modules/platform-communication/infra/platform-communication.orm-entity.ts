import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Instance-wide banner and maintenance mode (one row, id 1). Global: no RLS. */
@Entity('platform_communication')
export class PlatformCommunicationOrmEntity {
  @PrimaryColumn({ type: 'smallint' }) id!: number;
  @Column({
    name: 'banner_message',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  bannerMessage!: string | null;
  @Column({
    name: 'banner_level',
    type: 'varchar',
    length: 10,
    default: 'info',
  })
  bannerLevel!: 'info' | 'warning';
  @Column({ name: 'banner_until', type: 'timestamptz', nullable: true })
  bannerUntil!: Date | null;
  @Column({ name: 'maintenance_enabled', type: 'boolean', default: false })
  maintenanceEnabled!: boolean;
  @Column({
    name: 'maintenance_message',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  maintenanceMessage!: string | null;
  @Column({ name: 'updated_at', type: 'timestamptz', nullable: true })
  updatedAt!: Date | null;
  @Column({
    name: 'updated_by_email',
    type: 'varchar',
    length: 320,
    nullable: true,
  })
  updatedByEmail!: string | null;
}
