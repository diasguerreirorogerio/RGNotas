import type { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import type { DataSource } from 'typeorm';
import type { FiscalPortalBreaker } from '@/modules/invoice/application/fiscal-portal-breaker';
import type { HeartbeatService } from './heartbeat.service';
import { SystemStatusService } from './system-status.service';

const NOW = new Date('2026-12-22T12:00:00Z');
const beat = (role: string, at: string, migration = 'M1797050000000') =>
  JSON.stringify({
    role,
    at,
    commit: 'abc',
    latestMigration: migration,
    host: role,
    startedAt: at,
  });

function setup(opts: {
  worker?: string | null;
  applied?: string;
  stuck?: number;
  dead?: number;
  rtcOk?: boolean | 'throw';
  dbFails?: boolean;
}) {
  const redis = {
    info: jest
      .fn()
      .mockResolvedValue('# Memory\r\nused_memory:100\r\nmaxmemory:1000\r\n'),
    mget: jest
      .fn()
      .mockResolvedValue([
        beat('api', '2026-12-22T11:59:40Z'),
        opts.worker === undefined
          ? beat('worker', '2026-12-22T11:59:30Z')
          : opts.worker,
      ]),
  } as unknown as Redis;
  const runner = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn().mockResolvedValue(undefined),
    release: jest.fn(),
    query: jest.fn(async (sql: string) => {
      if (opts.dbFails) throw new Error('down');
      if (sql.includes('migrations'))
        return [{ name: opts.applied ?? 'M1797050000000' }];
      if (sql.includes('pg_database_size')) return [{ bytes: '2048' }];
      if (sql.includes('pg_total_relation_size'))
        return [{ table: 'nfse_invoices', bytes: '1024' }];
      if (sql.includes('outbox_messages'))
        return [{ stuck: opts.stuck ?? 0, dead: opts.dead ?? 0 }];
      return [];
    }),
  };
  const dataSource = {
    options: { schema: 'rgnotas' },
    createQueryRunner: () => runner,
  } as unknown as DataSource;
  const heartbeat = {
    role: 'api',
    self: () => ({
      commit: 'abc',
      latestMigration: 'M1797050000000',
      host: 'api',
      startedAt: '',
    }),
  } as unknown as HeartbeatService;
  const config = {
    get: (key: string) =>
      key === 'rtc.url'
        ? 'http://rtc:8080/api/'
        : key === 'DATA_RETENTION_ENABLED'
          ? true
          : undefined,
  } as unknown as ConfigService;
  const breaker = {
    status: jest.fn().mockResolvedValue({ since: null }),
    authorities: jest.fn().mockResolvedValue([
      {
        authority: 'nfe-go-1',
        available: false,
        since: new Date('2026-12-22T11:00:00Z'),
      },
      {
        authority: 'nfe-sp-1',
        available: false,
        since: new Date('2026-12-22T11:55:00Z'),
      },
    ]),
  } as unknown as FiscalPortalBreaker;
  const fetcher = jest.fn(async () => {
    if (opts.rtcOk === 'throw') throw new Error('refused');
    return {
      ok: opts.rtcOk !== false,
      status: opts.rtcOk === false ? 503 : 200,
    };
  });
  const service = new SystemStatusService(
    redis,
    dataSource,
    heartbeat,
    config,
    breaker,
    fetcher as unknown as typeof fetch,
  );
  return { service, fetcher };
}

const level = (
  s: { checks: { code: string; level: string; detail?: string }[] },
  code: string,
) => s.checks.find((c) => c.code === code);

describe('SystemStatusService', () => {
  it('is all ok when both processes beat, migrations ran and the queue moves', async () => {
    const { service, fetcher } = setup({});
    const status = await service.snapshot(NOW);
    expect(level(status, 'worker')?.level).toBe('ok');
    expect(level(status, 'same_build')?.level).toBe('ok');
    expect(level(status, 'migrations')?.level).toBe('ok');
    expect(level(status, 'rtc')?.level).toBe('ok');
    expect(fetcher).toHaveBeenCalledWith(
      'http://rtc:8080/api/calculadora/dados-abertos/versao',
      expect.anything(),
    );
    expect(status.resources).toMatchObject({
      databaseBytes: 2048,
      largestTables: [{ table: 'nfse_invoices', bytes: 1024 }],
      redisUsedBytes: 100,
      redisMaxBytes: 1000,
      retentionEnabled: true,
    });
    expect(level(status, 'redis_memory')).toEqual({
      code: 'redis_memory',
      level: 'ok',
      detail: '10%',
    });
    expect(level(status, 'retention')?.level).toBe('ok');
    // Only the authority down for more than 30 minutes counts.
    expect(level(status, 'fiscal_portal')).toEqual({
      code: 'fiscal_portal',
      level: 'warning',
      detail: 'nfe-go-1',
    });
  });

  it('reports a stopped worker, a pending migration and a stuck queue', async () => {
    const { service } = setup({
      worker: beat('worker', '2026-12-22T11:40:00Z'),
      applied: 'M1797040000000',
      stuck: 4,
      dead: 1,
      rtcOk: 'throw',
    });
    const status = await service.snapshot(NOW);
    expect(status.level).toBe('error');
    expect(level(status, 'worker')).toMatchObject({
      level: 'error',
      detail: '2026-12-22T11:40:00Z',
    });
    expect(level(status, 'same_build')).toBeUndefined();
    expect(level(status, 'migrations')?.level).toBe('error');
    expect(level(status, 'outbox_stuck')).toMatchObject({
      level: 'error',
      detail: '4',
    });
    expect(level(status, 'outbox_dead')).toMatchObject({
      level: 'warning',
      detail: '1',
    });
    expect(level(status, 'rtc')?.level).toBe('error');
  });

  it('warns when the worker runs another build and never throws when the database is down', async () => {
    const { service } = setup({
      worker: beat('worker', '2026-12-22T11:59:30Z', 'M1797040000000'),
      dbFails: true,
    });
    const status = await service.snapshot(NOW);
    expect(level(status, 'same_build')?.level).toBe('warning');
    expect(level(status, 'migrations')).toMatchObject({
      level: 'error',
      detail: 'db',
    });
  });
});
