import {
  activeHold,
  addDays,
  daysBetween,
  nonpaymentStage,
  nonpaymentSuspendDay,
} from './nonpayment';

describe('nonpaymentStage', () => {
  // Due on 1 March, 7 days of grace (the plan stops on 8 March), suspended 15 days later.
  const at = (today: string, suspendDays = 15, graceDays = 7) =>
    nonpaymentStage({ dueDay: '2026-03-01', today, graceDays, suspendDays });

  it('does nothing inside the grace', () => {
    expect(at('2026-03-01')).toBeNull();
    expect(at('2026-03-07')).toBeNull();
  });

  it('says the plan is paused from the end of the grace until the warning', () => {
    expect(at('2026-03-08')).toEqual({
      kind: 'paused',
      suspendDay: '2026-03-23',
    });
    expect(at('2026-03-19')?.kind).toBe('paused');
  });

  it('warns three days before the suspension', () => {
    expect(at('2026-03-20')?.kind).toBe('warning');
    expect(at('2026-03-22')?.kind).toBe('warning');
  });

  it('suspends on the day, and catches up for a week only', () => {
    expect(at('2026-03-23')?.kind).toBe('suspend');
    expect(at('2026-03-29')?.kind).toBe('suspend');
    expect(at('2026-03-30')).toBeNull();
    expect(at('2026-09-01')).toBeNull();
  });

  it('skips the warning when the wait is too short for it', () => {
    expect(at('2026-03-08', 2)?.kind).toBe('paused');
    expect(at('2026-03-09', 2)?.kind).toBe('paused');
    expect(at('2026-03-10', 2)?.kind).toBe('suspend');
  });

  it('never suspends when switched off (0 days)', () => {
    expect(at('2026-03-08', 0)).toBeNull();
    expect(at('2026-03-23', 0)).toBeNull();
  });

  it('counts from the due date when there is no grace', () => {
    expect(at('2026-03-01', 15, 0)?.kind).toBe('paused');
    expect(at('2026-03-16', 15, 0)?.kind).toBe('suspend');
  });

  it('adds days across months', () => {
    expect(addDays('2026-01-30', 3)).toBe('2026-02-02');
  });

  it('waits while a hold lasts and moves the suspension to its end', () => {
    const held = (today: string, holdDay: string | null) =>
      nonpaymentStage({
        dueDay: '2026-03-01',
        today,
        graceDays: 7,
        suspendDays: 15,
        holdDay,
      });
    expect(held('2026-03-22', '2026-04-02')).toBeNull();
    expect(held('2026-04-01', '2026-04-02')).toBeNull();
    expect(held('2026-04-02', '2026-04-02')).toEqual({
      kind: 'suspend',
      suspendDay: '2026-04-02',
    });
    // A short hold before the planned day only skips the notices while it lasts.
    expect(held('2026-03-10', '2026-03-12')).toBeNull();
    expect(held('2026-03-12', '2026-03-12')?.kind).toBe('paused');
    expect(held('2026-03-23', '2026-03-12')?.kind).toBe('suspend');
  });

  it('ignores a hold given for an earlier bill', () => {
    expect(activeHold('2026-03-01', '2026-02-20')).toBeNull();
    expect(activeHold('2026-03-01', null)).toBeNull();
    expect(activeHold('2026-03-01', '2026-03-05')).toBe('2026-03-05');
    expect(
      nonpaymentSuspendDay({
        dueDay: '2026-03-01',
        graceDays: 7,
        suspendDays: 15,
        holdDay: '2026-02-20',
      }),
    ).toBe('2026-03-23');
  });

  it('counts the days between two days', () => {
    expect(daysBetween('2026-03-01', '2026-03-23')).toBe(22);
    expect(daysBetween('2026-03-23', '2026-03-01')).toBe(-22);
  });
});
