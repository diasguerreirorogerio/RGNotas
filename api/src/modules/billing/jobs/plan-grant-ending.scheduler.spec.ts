import {
  PlanGrantEndingScheduler,
  grantStage,
} from './plan-grant-ending.scheduler';

const DAY = 86_400_000;
const now = new Date('2026-12-03T11:20:00.000Z');

function build(grants: Record<string, Date | null>) {
  const published: Array<{
    tenantId: string;
    notice: Record<string, unknown>;
  }> = [];
  const discovery = {
    visit: jest.fn(
      async (_kind: string, work: (t: string) => Promise<void>) => {
        for (const tenantId of Object.keys(grants)) await work(tenantId);
      },
    ),
  };
  const billing = {
    current: jest.fn(async (tenantId: string) => ({
      plan: { name: 'Empresa', slug: 'empresa' },
      billing: {
        complimentarySince: new Date(now.getTime() - 30 * DAY),
        complimentaryUntil: grants[tenantId],
      },
    })),
  };
  const events = {
    publishBestEffort: jest.fn(
      (event: { tenantId: string; notice: Record<string, unknown> }) =>
        published.push(event),
    ),
  };
  const ops = { notify: jest.fn(async () => undefined) };
  const config = { get: () => 'https://painel.test/app' };
  const scheduler = new PlanGrantEndingScheduler(
    discovery as never,
    billing as never,
    events as never,
    ops,
    config as never,
  );
  return { scheduler, published, ops };
}

describe('PlanGrantEndingScheduler', () => {
  it('warns 7 days ahead and then the day before', () => {
    expect(grantStage(new Date(now.getTime() + 6 * DAY), now.getTime())).toBe(
      7,
    );
    expect(
      grantStage(new Date(now.getTime() + 20 * 3_600_000), now.getTime()),
    ).toBe(1);
  });

  it('tells each owner and sends the operators one list with the way to extend', async () => {
    const t1 = '11111111-1111-4111-8111-111111111111';
    const t2 = '22222222-2222-4222-8222-222222222222';
    const t3 = '33333333-3333-4333-8333-333333333333';
    const f = build({
      [t1]: new Date(now.getTime() + 6 * DAY),
      [t2]: new Date(now.getTime() + 12 * 3_600_000),
      [t3]: null, // no end date: nothing to warn
    });
    await f.scheduler.warn(now);
    expect(
      f.published.map((e) => [e.tenantId, e.notice.kind, e.notice.stage]),
    ).toEqual([
      [t1, 'plan-grant-ending', 7],
      [t2, 'plan-grant-ending', 1],
    ]);
    expect(f.ops.notify).toHaveBeenCalledTimes(1);
    const [alert] = (
      f.ops.notify.mock.calls as unknown as Array<
        [{ title: string; explanation: string; rows: string[][] }]
      >
    )[0];
    expect(alert.title).toBe('2 planos cedidos terminam em até 7 dias');
    expect(alert.explanation).toContain(
      'https://painel.test/app/admin/billing',
    );
    expect(alert.rows).toHaveLength(2);
  });

  it('stays quiet when nothing ends soon', async () => {
    const f = build({});
    await f.scheduler.warn(now);
    expect(f.ops.notify).not.toHaveBeenCalled();
  });
});
