import { addDays, nonpaymentStage } from './nonpayment';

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
});
