import { RenewalNoticesScheduler } from './renewal-notices.scheduler';

function setup(acquired = true) {
  const tenants = ['t1', 't2', 't3'];
  const discovery = {
    visit: jest.fn(
      async (_kind: string, work: (id: string) => Promise<void>) => {
        for (const id of tenants) await work(id);
      },
    ),
  };
  const invoices = {
    sendNotice: jest
      .fn()
      .mockResolvedValueOnce('sent')
      .mockRejectedValueOnce(new Error('smtp'))
      .mockResolvedValueOnce('nothing-due'),
  };
  const locks = { acquire: jest.fn().mockResolvedValue(acquired) };
  return {
    scheduler: new RenewalNoticesScheduler(
      discovery as never,
      invoices as never,
      locks as never,
    ),
    discovery,
    invoices,
    locks,
  };
}

describe('RenewalNoticesScheduler', () => {
  it('visits the paid plans near their due date; one failure does not stop the pass', async () => {
    const { scheduler, discovery } = setup();
    const counts = await scheduler.run(new Date('2026-12-13T11:40:00Z'));
    expect(discovery.visit).toHaveBeenCalledWith(
      'renewal-notices',
      expect.any(Function),
    );
    expect(counts).toEqual({ sent: 1, failed: 1, 'nothing-due': 1 });
  });

  it('only one worker runs each pass', async () => {
    const { scheduler, invoices } = setup(false);
    expect(await scheduler.run(new Date())).toEqual({});
    expect(invoices.sendNotice).not.toHaveBeenCalled();
  });
});
