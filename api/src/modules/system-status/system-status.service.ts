import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import type Redis from 'ioredis';
import { statfs } from 'node:fs/promises';
import { DataSource } from 'typeorm';
import { REDIS_CLIENT } from '@/infra/redis/redis.constants';
import {
  runAsSystem,
  runWithoutDatabaseScope,
} from '@/infra/persistence/typeorm/tenant-context.storage';
import { FiscalPortalBreaker } from '@/modules/invoice/application/fiscal-portal-breaker';
import { schemaQualifier } from '@/modules/platform-admin/infra/read/schema-qualifier';
import { heartbeatKey, isAlive, parseHeartbeat } from './heartbeat';
import { HeartbeatService } from './heartbeat.service';
import {
  BACKUP_LAST_KEY,
  parseRedisMemory,
  RETENTION_LAST_KEY,
  usageCheck,
  type SystemResources,
  backupCheck,
  check,
  migrationsPending,
  worstLevel,
  type SystemCheck,
  type SystemStatus,
} from './system-status';

/** A pending outbox message older than this means the worker is not draining the queue. */
export const OUTBOX_STUCK_MINUTES = 15;
/** A government portal down for longer than this is worth a look (notes wait in the queue). */
export const PORTAL_DOWN_MINUTES = 30;
const RTC_TIMEOUT_MS = 5_000;

type Fetch = typeof fetch;

/**
 * Admin → Sistema and the outage alerts: are the API and the worker alive and on the same build,
 * did every migration run, is the queue moving, does the calculator answer, are the portals up.
 * Reads only; every check that fails to run reports itself as an error instead of throwing.
 */
@Injectable()
export class SystemStatusService {
  private readonly t: (table: string) => string;
  private readonly schemaName: string;
  private readonly fetcher: Fetch;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly heartbeat: HeartbeatService,
    private readonly config: ConfigService,
    @Optional() private readonly breaker?: FiscalPortalBreaker,
    @Optional() @Inject('SYSTEM_STATUS_FETCH') fetcher?: Fetch,
  ) {
    this.t = schemaQualifier(dataSource);
    const options = dataSource.options;
    this.schemaName =
      ('schema' in options && typeof options.schema === 'string'
        ? options.schema
        : undefined) ?? 'rgnotas';
    this.fetcher = fetcher ?? fetch;
  }

  async snapshot(now = new Date()): Promise<SystemStatus> {
    const self = this.heartbeat.self();
    const [apiRaw, workerRaw, backupRaw, retentionRaw] = await this.redis
      .mget(
        heartbeatKey('api'),
        heartbeatKey('worker'),
        BACKUP_LAST_KEY,
        RETENTION_LAST_KEY,
      )
      .catch(() => [null, null, null, null]);
    const api = parseHeartbeat(apiRaw ?? null);
    const worker = parseHeartbeat(workerRaw ?? null);
    const checks: SystemCheck[] = [];

    // This process is alive by definition; the other one must have beaten recently.
    for (const [code, beat] of [
      ['api', api],
      ['worker', worker],
    ] as const) {
      const alive = this.heartbeat.role === code || isAlive(beat, now);
      checks.push(
        check(code, alive ? 'ok' : 'error', alive ? undefined : beat?.at),
      );
    }

    if (api && worker && isAlive(api, now) && isAlive(worker, now)) {
      const same =
        api.latestMigration === worker.latestMigration &&
        (api.commit === null ||
          worker.commit === null ||
          api.commit === worker.commit);
      checks.push(check('same_build', same ? 'ok' : 'warning'));
    }

    const db = await this.database(now).catch(() => null);
    if (db === null) {
      checks.push(check('migrations', 'error', 'db'));
    } else {
      const pending = migrationsPending(self.latestMigration, db.applied);
      checks.push(
        check(
          'migrations',
          pending ? 'error' : 'ok',
          pending ? (self.latestMigration ?? '') : undefined,
        ),
        check(
          'outbox_stuck',
          db.stuck > 0 ? 'error' : 'ok',
          db.stuck > 0 ? String(db.stuck) : undefined,
        ),
        check(
          'outbox_dead',
          db.dead > 0 ? 'warning' : 'ok',
          db.dead > 0 ? String(db.dead) : undefined,
        ),
      );
    }

    const rtc = await this.rtc();
    if (rtc) checks.push(rtc);
    checks.push(...(await this.portals(now)));
    checks.push(backupCheck(backupRaw ?? null, now));

    const resources = await this.resources(db, retentionRaw ?? null);
    const disk = usageCheck(
      'disk',
      resources.diskTotalBytes !== null && resources.diskFreeBytes !== null
        ? resources.diskTotalBytes - resources.diskFreeBytes
        : null,
      resources.diskTotalBytes,
    );
    if (disk) checks.push(disk);
    const redisMemory = usageCheck(
      'redis_memory',
      resources.redisUsedBytes,
      resources.redisMaxBytes,
    );
    if (redisMemory) checks.push(redisMemory);
    // Off is a choice (it only counts and logs), shown in the panel and never e-mailed.
    checks.push(
      check(
        'retention',
        resources.retentionEnabled ? 'ok' : 'warning',
        resources.retentionEnabled
          ? (resources.retentionLastRun ?? undefined)
          : undefined,
      ),
    );

    return {
      checkedAt: now.toISOString(),
      level: worstLevel(checks),
      api,
      worker,
      self,
      appliedMigration: db?.applied ?? null,
      checks,
      resources,
    };
  }

  private database(now: Date): Promise<{
    applied: string | null;
    stuck: number;
    dead: number;
    databaseBytes: number | null;
    largestTables: { table: string; bytes: number }[];
  }> {
    return runWithoutDatabaseScope(async () => {
      const runner = this.dataSource.createQueryRunner();
      await runner.connect();
      try {
        await runAsSystem('system-status', () => runner.startTransaction());
        await runner.query('SET TRANSACTION READ ONLY');
        const [applied] = (await runner.query(
          `SELECT name FROM ${this.t('migrations')} ORDER BY timestamp DESC LIMIT 1`,
        )) as { name: string }[];
        const [counts] = (await runner.query(
          `SELECT
             count(*) FILTER (WHERE status = 'pending' AND available_at < $1::timestamptz - interval '${OUTBOX_STUCK_MINUTES} minutes')::int AS stuck,
             count(*) FILTER (WHERE status = 'dead' AND updated_at > $1::timestamptz - interval '24 hours')::int AS dead
           FROM ${this.t('outbox_messages')}`,
          [now],
        )) as { stuck: number; dead: number }[];
        const [size] = (await runner.query(
          'SELECT pg_database_size(current_database())::bigint AS bytes',
        )) as { bytes: string }[];
        const largest = (await runner.query(
          `SELECT c.relname AS table, pg_total_relation_size(c.oid)::bigint AS bytes
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = $1 AND c.relkind = 'r'
           ORDER BY pg_total_relation_size(c.oid) DESC LIMIT 5`,
          [this.schemaName],
        )) as { table: string; bytes: string }[];
        await runner.commitTransaction();
        return {
          applied: applied?.name ?? null,
          stuck: Number(counts?.stuck ?? 0),
          dead: Number(counts?.dead ?? 0),
          databaseBytes: size ? Number(size.bytes) : null,
          largestTables: largest.map((r) => ({
            table: r.table,
            bytes: Number(r.bytes),
          })),
        };
      } catch (error) {
        await runner.rollbackTransaction().catch(() => undefined);
        throw error;
      } finally {
        await runner.release();
      }
    });
  }

  private async resources(
    db: {
      databaseBytes: number | null;
      largestTables: { table: string; bytes: number }[];
    } | null,
    retentionLastRun: string | null,
  ): Promise<SystemResources> {
    const memory = await this.redis
      .info('memory')
      .then(parseRedisMemory)
      .catch(() => ({ used: null, max: null }));
    // The container's root shares the server disk, so this is close to the VPS disk.
    const disk = await statfs('/')
      .then((s) => ({ total: s.blocks * s.bsize, free: s.bavail * s.bsize }))
      .catch(() => ({ total: null, free: null }));
    return {
      databaseBytes: db?.databaseBytes ?? null,
      largestTables: db?.largestTables ?? [],
      redisUsedBytes: memory.used,
      redisMaxBytes: memory.max,
      diskTotalBytes: disk.total,
      diskFreeBytes: disk.free,
      retentionEnabled:
        this.config.get<boolean>('DATA_RETENTION_ENABLED') === true,
      retentionLastRun,
    };
  }

  private async rtc(): Promise<SystemCheck | null> {
    const base = this.config.get<string>('rtc.url')?.replace(/\/+$/, '');
    if (!base) return null;
    try {
      const response = await this.fetcher(
        `${base}/calculadora/dados-abertos/versao`,
        { signal: AbortSignal.timeout(RTC_TIMEOUT_MS) },
      );
      return response.ok
        ? check('rtc', 'ok')
        : check('rtc', 'error', String(response.status));
    } catch {
      return check('rtc', 'error');
    }
  }

  private async portals(now: Date): Promise<SystemCheck[]> {
    if (!this.breaker) return [];
    try {
      const down: string[] = [];
      const limit = now.getTime() - PORTAL_DOWN_MINUTES * 60_000;
      const nfse = await this.breaker.status('live');
      if (nfse.since && nfse.since.getTime() < limit) down.push('nfse');
      for (const a of await this.breaker.authorities()) {
        if (!a.available && a.since && a.since.getTime() < limit)
          down.push(a.authority);
      }
      return [
        check(
          'fiscal_portal',
          down.length ? 'warning' : 'ok',
          down.length ? down.join(', ') : undefined,
        ),
      ];
    } catch {
      return [];
    }
  }
}
