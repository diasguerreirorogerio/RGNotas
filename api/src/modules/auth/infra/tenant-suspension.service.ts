import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantOrmEntity } from '@/infra/persistence/typeorm/entities/tenant.orm-entity';
import { runAsSystem } from '@/infra/persistence/typeorm/tenant-context.storage';

const REFRESH_MS = 30_000;

export type TenantSuspension = { since: Date; reason: string | null };

/**
 * The accounts suspended in Admin → Usuários. Every request checks this list, so it is kept in
 * memory and refreshed every 30 seconds (each API and worker process); the process that suspends
 * refreshes at once. Reading the list fails open: a database blip never locks every account out.
 */
@Injectable()
export class TenantSuspensionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TenantSuspensionService.name);
  private suspended = new Set<string>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectRepository(TenantOrmEntity)
    private readonly tenants: Repository<TenantOrmEntity>,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.refresh();
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  isSuspended(tenantId: string | null | undefined): boolean {
    return !!tenantId && this.suspended.has(tenantId);
  }

  async refresh(): Promise<void> {
    try {
      const rows = await runAsSystem('tenant-suspension', () =>
        this.tenants
          .createQueryBuilder('t')
          .select('t.id', 'id')
          .where('t.suspended_at IS NOT NULL')
          .getRawMany<{ id: string }>(),
      );
      this.suspended = new Set(rows.map((row) => row.id));
    } catch (error) {
      this.logger.warn({
        event: 'tenant_suspension_refresh_failed',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async find(tenantId: string): Promise<TenantSuspension | null> {
    const row = await runAsSystem('tenant-suspension', () =>
      this.tenants
        .createQueryBuilder('t')
        .select(['t.suspended_at AS since', 't.suspended_reason AS reason'])
        .where('t.id = :tenantId', { tenantId })
        .getRawOne<{ since: Date | null; reason: string | null }>(),
    );
    return row?.since ? { since: row.since, reason: row.reason } : null;
  }

  async exists(tenantId: string): Promise<boolean> {
    const row = await runAsSystem('tenant-suspension', () =>
      this.tenants
        .createQueryBuilder('t')
        .select('t.id', 'id')
        .where('t.id = :tenantId', { tenantId })
        .getRawOne<{ id: string }>(),
    );
    return !!row;
  }

  /** True when the account exists. Suspending a suspended account keeps the first date. */
  async suspend(tenantId: string, reason: string): Promise<boolean> {
    const result = await runAsSystem('tenant-suspension', () =>
      this.tenants
        .createQueryBuilder()
        .update()
        .set({
          suspendedAt: () => 'COALESCE(suspended_at, now())',
          suspendedReason: reason,
        })
        .where('id = :tenantId', { tenantId })
        .execute(),
    );
    await this.refresh();
    return (result.affected ?? 0) > 0;
  }

  async reactivate(tenantId: string): Promise<boolean> {
    const result = await runAsSystem('tenant-suspension', () =>
      this.tenants
        .createQueryBuilder()
        .update()
        .set({ suspendedAt: null, suspendedReason: null })
        .where('id = :tenantId', { tenantId })
        // A deleted account (LGPD) stays closed for good.
        .andWhere('deleted_at IS NULL')
        .execute(),
    );
    await this.refresh();
    return (result.affected ?? 0) > 0;
  }
}
