import { newestMigration } from './build-info';
import { isAlive, parseHeartbeat, type Heartbeat } from './heartbeat';
import {
  backupCheck,
  migrationsPending,
  parseRedisMemory,
  usageCheck,
  worstLevel,
} from './system-status';
import { describeCheck } from './system-alert.text';

describe('system status helpers', () => {
  it('picks the newest migration by its timestamp, not by name', () => {
    expect(
      newestMigration([
        'ZetaFirst1790000000000',
        'AlphaLast1797050000000',
        'Middle1795000000000',
      ]),
    ).toBe('AlphaLast1797050000000');
    expect(newestMigration([])).toBeNull();
  });

  it('flags a migration bundled in the build but not applied yet', () => {
    expect(migrationsPending('B1797050000000', 'A1797040000000')).toBe(true);
    expect(migrationsPending('B1797050000000', 'B1797050000000')).toBe(false);
    expect(migrationsPending('B1797050000000', null)).toBe(true);
    expect(migrationsPending(null, null)).toBe(false);
  });

  it('reads a heartbeat and treats an old one as stopped', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    const beat = parseHeartbeat(
      JSON.stringify({
        role: 'worker',
        at: '2026-12-22T11:59:00Z',
        commit: null,
        latestMigration: null,
        host: 'w',
        startedAt: '',
      }),
    ) as Heartbeat;
    expect(isAlive(beat, now)).toBe(true);
    expect(isAlive({ ...beat, at: '2026-12-22T11:50:00Z' }, now)).toBe(false);
    expect(isAlive(null, now)).toBe(false);
    expect(parseHeartbeat('not json')).toBeNull();
  });

  it('takes the worst level and describes every check in Portuguese', () => {
    expect(worstLevel([{ code: 'api', level: 'ok' }])).toBe('ok');
    expect(
      worstLevel([
        { code: 'api', level: 'ok' },
        { code: 'rtc', level: 'warning' },
        { code: 'worker', level: 'error' },
      ]),
    ).toBe('error');
    expect(
      describeCheck({ code: 'outbox_stuck', level: 'error', detail: '3' }),
    ).toContain('3 tarefa');
    expect(describeCheck({ code: 'worker', level: 'ok' }, true)).toContain(
      'voltou',
    );
  });

  it('reads the backup age: never reported, recent, or too old', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    expect(backupCheck(null, now)).toEqual({
      code: 'backup',
      level: 'warning',
    });
    expect(backupCheck('2026-12-22T03:15:00Z', now)).toEqual({
      code: 'backup',
      level: 'ok',
      detail: '2026-12-22T03:15:00.000Z',
    });
    expect(backupCheck('2026-12-20T03:15:00Z', now).level).toBe('error');
  });

  it('reads Redis memory and grades a usage share', () => {
    expect(parseRedisMemory('used_memory:300\r\nmaxmemory:0\r\n')).toEqual({
      used: 300,
      max: 0,
    });
    expect(usageCheck('redis_memory', 300, 0)).toBeNull();
    expect(usageCheck('disk', 79, 100)?.level).toBe('ok');
    expect(usageCheck('disk', 80, 100)).toEqual({
      code: 'disk',
      level: 'warning',
      detail: '80%',
    });
    expect(usageCheck('disk', 96, 100)?.level).toBe('error');
  });
});
