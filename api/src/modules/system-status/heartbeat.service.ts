import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '@/infra/redis/redis.constants';
import { buildInfo, type BuildInfo } from './build-info';
import {
  HEARTBEAT_EVERY_MS,
  heartbeatKey,
  type Heartbeat,
  type ProcessRole,
} from './heartbeat';
import { BundledMigrations } from './bundled-migrations';

export const PROCESS_ROLE = Symbol('PROCESS_ROLE');

/** Tells the other process, every 30 s, that this one is alive and which build it runs. */
@Injectable()
export class HeartbeatService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(HeartbeatService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(PROCESS_ROLE) readonly role: ProcessRole,
    private readonly migrations: BundledMigrations,
  ) {}

  onModuleInit(): void {
    void this.beat();
    this.timer = setInterval(() => void this.beat(), HEARTBEAT_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  self(): BuildInfo {
    return buildInfo(this.migrations.newest());
  }

  async beat(now = new Date()): Promise<void> {
    const value: Heartbeat = {
      ...this.self(),
      role: this.role,
      at: now.toISOString(),
    };
    try {
      await this.redis.set(
        heartbeatKey(this.role),
        JSON.stringify(value),
        'EX',
        24 * 3600,
      );
    } catch (error) {
      this.logger.warn({
        event: 'heartbeat_failed',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
