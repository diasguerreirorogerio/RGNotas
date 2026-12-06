import { NonpaymentScheduler } from './nonpayment.scheduler';

function setup(
  acquired = true,
  suspended = [
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002',
  ],
) {
  const discovery = {
    visit: jest.fn(
      async (_kind: string, work: (id: string) => Promise<void>) => {
        for (const id of ['t1', 't2', 't3']) await work(id);
      },
    ),
  };
  const nonpayment = {
    process: jest
      .fn()
      .mockResolvedValueOnce('suspended')
      .mockRejectedValueOnce(new Error('smtp'))
      .mockResolvedValueOnce('nothing-due'),
    reactivateIfSettled: jest
      .fn()
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error('db')),
  };
  const suspensions = {
    refresh: jest.fn(async () => undefined),
    suspendedForNonpayment: () => suspended,
  };
  const locks = { acquire: jest.fn().mockResolvedValue(acquired) };
  return {
    scheduler: new NonpaymentScheduler(
      discovery as never,
      nonpayment as never,
      suspensions as never,
      locks as never,
    ),
    discovery,
    nonpayment,
    locks,
  };
}

describe('NonpaymentScheduler', () => {
  it('visits the plans past due; one failure does not stop the pass', async () => {
    const { scheduler, discovery } = setup();
    const counts = await scheduler.run(new Date('2026-12-13T11:50:00Z'));
    expect(discovery.visit).toHaveBeenCalledWith(
      'nonpayment',
      expect.any(Function),
    );
    expect(counts).toEqual({ suspended: 1, failed: 1, 'nothing-due': 1 });
  });

  it('only one worker runs each pass', async () => {
    const { scheduler, nonpayment } = setup(false);
    expect(await scheduler.run(new Date())).toEqual({});
    await expect(scheduler.reactivate(new Date())).resolves.toBe(0);
    expect(nonpayment.process).not.toHaveBeenCalled();
    expect(nonpayment.reactivateIfSettled).not.toHaveBeenCalled();
  });

  it('reactivates the accounts that paid; one failure does not stop the others', async () => {
    const { scheduler, nonpayment } = setup();
    await expect(scheduler.reactivate(new Date())).resolves.toBe(1);
    expect(nonpayment.reactivateIfSettled).toHaveBeenCalledTimes(2);
  });

  it('skips the lock when nobody is suspended for nonpayment', async () => {
    const { scheduler, locks } = setup(true, []);
    await expect(scheduler.reactivate(new Date())).resolves.toBe(0);
    expect(locks.acquire).not.toHaveBeenCalled();
  });
});
