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

export type SuspensionKind = 'admin' | 'nonpayment';

export type TenantSuspension = {
  since: Date;
  reason: string | null;
  kind: SuspensionKind;
};

/**
 * The accounts suspended in Admin → Usuários, or automatically for an unpaid plan (`nonpayment`,
 * which lifts by itself once the plan is paid). Every request checks this list, so it is kept in
 * memory and refreshed every 30 seconds (each API and worker process); the process that suspends
 * refreshes at once. Reading the list fails open: a database blip never locks every account out.
 */
@Injectable()
export class TenantSuspensionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TenantSuspensionService.name);
  private suspended = new Map<string, SuspensionKind>();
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

  /** Null when the account is not suspended. */
  kindOf(tenantId: string | null | undefined): SuspensionKind | null {
    return (tenantId && this.suspended.get(tenantId)) || null;
  }

  /** The accounts suspended for an unpaid plan, for the pass that lifts them once paid. */
  suspendedForNonpayment(): string[] {
    return [...this.suspended]
      .filter(([, kind]) => kind === 'nonpayment')
      .map(([id]) => id);
  }

  async refresh(): Promise<void> {
    try {
      const rows = await runAsSystem('tenant-suspension', () =>
        this.tenants
          .createQueryBuilder('t')
          .select('t.id', 'id')
          .addSelect('t.suspension_kind', 'kind')
          .where('t.suspended_at IS NOT NULL')
          .getRawMany<{ id: string; kind: SuspensionKind | null }>(),
      );
      this.suspended = new Map(
        rows.map((row) => [
          row.id,
          row.kind === 'nonpayment' ? 'nonpayment' : 'admin',
        ]),
      );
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
        .select([
          't.suspended_at AS since',
          't.suspended_reason AS reason',
          't.suspension_kind AS kind',
        ])
        .where('t.id = :tenantId', { tenantId })
        .getRawOne<{
          since: Date | null;
          reason: string | null;
          kind: SuspensionKind | null;
        }>(),
    );
    return row?.since
      ? {
          since: row.since,
          reason: row.reason,
          kind: row.kind === 'nonpayment' ? 'nonpayment' : 'admin',
        }
      : null;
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

  /**
   * True when the account exists. Suspending a suspended account keeps the first date. The platform
   * admin's suspension wins over an unpaid plan's: paying no longer lifts it.
   */
  async suspend(tenantId: string, reason: string): Promise<boolean> {
    const result = await runAsSystem('tenant-suspension', () =>
      this.tenants
        .createQueryBuilder()
        .update()
        .set({
          suspendedAt: () => 'COALESCE(suspended_at, now())',
          suspendedReason: reason,
          suspensionKind: 'admin',
        })
        .where('id = :tenantId', { tenantId })
        .execute(),
    );
    await this.refresh();
    return (result.affected ?? 0) > 0;
  }

  /** An unpaid plan. Only an active account: an account already suspended keeps its kind. */
  async suspendForNonpayment(
    tenantId: string,
    reason: string,
  ): Promise<boolean> {
    const result = await runAsSystem('tenant-suspension', () =>
      this.tenants
        .createQueryBuilder()
        .update()
        .set({
          suspendedAt: () => 'now()',
          suspendedReason: reason,
          suspensionKind: 'nonpayment',
        })
        .where('id = :tenantId', { tenantId })
        .andWhere('suspended_at IS NULL AND deleted_at IS NULL')
        .execute(),
    );
    await this.refresh();
    return (result.affected ?? 0) > 0;
  }

  /** The plan was paid: lifts only a suspension for nonpayment, never the admin's. */
  async reactivateAfterPayment(tenantId: string): Promise<boolean> {
    const result = await runAsSystem('tenant-suspension', () =>
      this.tenants
        .createQueryBuilder()
        .update()
        .set({ suspendedAt: null, suspendedReason: null, suspensionKind: null })
        .where('id = :tenantId', { tenantId })
        .andWhere("suspension_kind = 'nonpayment' AND deleted_at IS NULL")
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
        .set({ suspendedAt: null, suspendedReason: null, suspensionKind: null })
        .where('id = :tenantId', { tenantId })
        // A deleted account (LGPD) stays closed for good.
        .andWhere('deleted_at IS NULL')
        .execute(),
    );
    await this.refresh();
    return (result.affected ?? 0) > 0;
  }
}
