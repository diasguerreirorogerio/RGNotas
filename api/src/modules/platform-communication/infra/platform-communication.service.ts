import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type {
  PlatformCommunicationPatch,
  PlatformCommunicationSettings,
  PlatformStatus,
} from '../platform-communication.types';
import { PlatformCommunicationOrmEntity } from './platform-communication.orm-entity';

const ROW_ID = 1;
const REFRESH_MS = 15_000;

const EMPTY: PlatformCommunicationSettings = {
  banner: { message: null, level: 'info', until: null },
  maintenance: { enabled: false, message: null },
  updatedAt: null,
  updatedByEmail: null,
};

function toSettings(
  row: PlatformCommunicationOrmEntity | null,
): PlatformCommunicationSettings {
  if (!row) return EMPTY;
  return {
    banner: {
      message: row.bannerMessage,
      level: row.bannerLevel === 'warning' ? 'warning' : 'info',
      until: row.bannerUntil ? row.bannerUntil.toISOString() : null,
    },
    maintenance: {
      enabled: row.maintenanceEnabled,
      message: row.maintenanceMessage,
    },
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
    updatedByEmail: row.updatedByEmail,
  };
}

/**
 * The banner and the maintenance mode set in Admin → Comunicação. Every request checks the
 * maintenance mode, so the row is kept in memory and refreshed every 15 seconds; the process that
 * saves refreshes at once. A failed read keeps the last value (a blip never turns maintenance on).
 */
@Injectable()
export class PlatformCommunicationService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PlatformCommunicationService.name);
  private settings: PlatformCommunicationSettings = EMPTY;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectRepository(PlatformCommunicationOrmEntity)
    private readonly rows: Repository<PlatformCommunicationOrmEntity>,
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

  async refresh(): Promise<void> {
    try {
      this.settings = toSettings(
        await this.rows.findOne({ where: { id: ROW_ID } }),
      );
    } catch (error) {
      this.logger.warn({
        event: 'platform_communication_refresh_failed',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** The stored settings (Admin → Comunicação). */
  current(): PlatformCommunicationSettings {
    return this.settings;
  }

  maintenance(): PlatformStatus['maintenance'] {
    return this.settings.maintenance;
  }

  /** What the dashboard shows: the banner only while it lasts. */
  status(now: Date = new Date()): PlatformStatus {
    const { banner, maintenance } = this.settings;
    const live =
      !!banner.message &&
      (!banner.until || new Date(banner.until).getTime() > now.getTime());
    return {
      banner: live ? { message: banner.message!, level: banner.level } : null,
      maintenance,
    };
  }

  async save(
    patch: PlatformCommunicationPatch,
    updatedByEmail: string,
  ): Promise<PlatformCommunicationSettings> {
    await this.rows.upsert(
      {
        id: ROW_ID,
        ...(patch.banner
          ? {
              bannerMessage: patch.banner.message,
              bannerLevel: patch.banner.level,
              bannerUntil: patch.banner.until,
            }
          : {}),
        ...(patch.maintenance
          ? {
              maintenanceEnabled: patch.maintenance.enabled,
              maintenanceMessage: patch.maintenance.message,
            }
          : {}),
        updatedAt: new Date(),
        updatedByEmail,
      },
      ['id'],
    );
    await this.refresh();
    return this.settings;
  }
}
