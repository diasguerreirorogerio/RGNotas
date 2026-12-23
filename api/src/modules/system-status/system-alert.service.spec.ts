import type { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import type {
  MillionSendEmailProvider,
  SendEmailInput,
} from '@/infra/external/email/mmsend-email.provider';
import type { HeartbeatService } from './heartbeat.service';
import type { SystemCheck } from './system-status';
import { SystemAlertService } from './system-alert.service';
import type { SystemStatusService } from './system-status.service';

function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    set: jest.fn(async (key: string, value: string, ..._rest: unknown[]) => {
      if (_rest.includes('NX') && store.has(key)) return null;
      store.set(key, value);
      return 'OK';
    }),
    del: jest.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
  };
}

function setup(env: Record<string, string> = {}) {
  const redis = fakeRedis();
  let checks: SystemCheck[] = [];
  const status = {
    snapshot: jest.fn(async () => ({ checks })),
  } as unknown as SystemStatusService;
  const email = {
    send: jest
      .fn<Promise<{ id: string }>, [SendEmailInput]>()
      .mockResolvedValue({ id: '1' }),
  };
  const config = {
    get: (k: string) =>
      ({
        PLATFORM_ADMIN_EMAILS: 'Admin@Example.com',
        NODE_ENV: 'production',
        ...env,
      })[k],
  } as unknown as ConfigService;
  const service = new SystemAlertService(
    redis as unknown as Redis,
    status,
    { role: 'worker' } as HeartbeatService,
    email as unknown as MillionSendEmailProvider,
    config,
  );
  const round = async (next: SystemCheck[]) => {
    checks = next;
    redis.store.delete('rgnotas:system:alert-run');
    return service.run(new Date('2026-12-22T12:00:00Z'));
  };
  return { service, email, redis, round };
}

describe('SystemAlertService', () => {
  it('e-mails a problem once, keeps quiet while it lasts and says when it is back', async () => {
    const { email, round } = setup();
    expect(
      await round([
        { code: 'worker', level: 'error' },
        { code: 'api', level: 'ok' },
      ]),
    ).toEqual({
      raised: ['worker'],
      cleared: [],
    });
    expect(email.send).toHaveBeenCalledTimes(1);
    expect(email.send.mock.calls[0][0]).toMatchObject({
      to: ['admin@example.com'],
      subject: 'RG Notas: 1 problema(s) no sistema',
    });
    expect(email.send.mock.calls[0][0].text).toContain('o worker parou');

    expect(await round([{ code: 'worker', level: 'error' }])).toEqual({
      raised: [],
      cleared: [],
    });
    expect(email.send).toHaveBeenCalledTimes(1);

    expect(await round([{ code: 'worker', level: 'ok' }])).toEqual({
      raised: [],
      cleared: ['worker'],
    });
    expect(email.send).toHaveBeenCalledTimes(2);
    expect(email.send.mock.calls[1][0].subject).toBe(
      'RG Notas: sistema normalizado',
    );
  });

  it('skips the round when the other process holds the lock', async () => {
    const { service, redis, email } = setup();
    redis.store.set('rgnotas:system:alert-run', 'api');
    expect(await service.run()).toEqual({ raised: [], cleared: [] });
    expect(email.send).not.toHaveBeenCalled();
  });

  it('sends to SYSTEM_ALERT_EMAILS when set', async () => {
    const { email, round } = setup({
      SYSTEM_ALERT_EMAILS: 'ops@example.com, b@example.com',
    });
    await round([{ code: 'rtc', level: 'error' }]);
    expect(email.send.mock.calls[0][0].to).toEqual([
      'ops@example.com',
      'b@example.com',
    ]);
  });

  it('never e-mails a backup that was never set up, but does e-mail a late one', async () => {
    const { email, round } = setup();
    await round([{ code: 'backup', level: 'warning' }]);
    expect(email.send).not.toHaveBeenCalled();
    await round([
      { code: 'backup', level: 'error', detail: '2026-12-20T03:15:00.000Z' },
    ]);
    expect(email.send.mock.calls[0][0].text).toContain('backup');
  });
});
