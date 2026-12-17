import { ConflictException } from '@nestjs/common';
import type { PixChargeService } from '@/modules/receivables/application/pix-charge.service';
import type { BillableDocument } from '@/modules/receivables/domain/receivable';
import type {
  InvoiceScheduleRepository,
  PendingScheduleCharge,
} from '../domain/invoice-schedule.repository';
import { ScheduleChargeService } from './schedule-charge.service';

const NOW = new Date('2026-12-10T12:00:00Z');
const T = '11111111-1111-4111-8111-111111111111';

const pending = (
  over: Partial<PendingScheduleCharge> = {},
): PendingScheduleCharge => ({
  runId: `run-${Math.random()}`,
  tenantId: T,
  environment: 'test',
  invoiceId: 'inv-1',
  pixCharge: { dueDays: 5, sendEmail: true, remind: true },
  createdAt: new Date('2026-12-09T12:00:00Z'),
  ...over,
});

function build(items: PendingScheduleCharge[], status: string | null) {
  const set: Array<[string, string, string | null]> = [];
  const repo = {
    listPendingCharges: jest.fn((limit: number, after?: string) =>
      Promise.resolve(after ? [] : items.slice(0, limit)),
    ),
    setChargeStatus: jest.fn(
      (runId: string, _t: string, s: string, error: string | null) => {
        set.push([runId, s, error]);
        return Promise.resolve();
      },
    ),
  };
  const documents = {
    find: jest.fn(() =>
      Promise.resolve(
        status === null ? null : ({ status } as unknown as BillableDocument),
      ),
    ),
  };
  const charges = { create: jest.fn(() => Promise.resolve({})) };
  const service = new ScheduleChargeService(
    repo as unknown as InvoiceScheduleRepository,
    documents,
    charges as unknown as PixChargeService,
  );
  service.now = () => NOW;
  return { service, set, charges };
}

describe('ScheduleChargeService.runPending', () => {
  it('charges an authorized note with the schedule options and marks the run as created', async () => {
    const item = pending();
    const { service, set, charges } = build([item], 'authorized');
    expect(await service.runPending()).toEqual({
      created: 1,
      skipped: 0,
      failed: 0,
      waiting: 0,
    });
    expect(charges.create).toHaveBeenCalledWith('inv-1', T, 'test', {
      dueDays: 5,
      sendEmail: true,
      remind: true,
    });
    expect(set).toEqual([[item.runId, 'created', null]]);
  });

  it('waits while the note is still being authorized, and gives up after 7 days', async () => {
    const fresh = pending();
    const old = pending({ createdAt: new Date('2026-12-01T12:00:00Z') });
    const { service, set, charges } = build([fresh, old], 'processing');
    expect(await service.runPending()).toMatchObject({ waiting: 1, failed: 1 });
    expect(charges.create).not.toHaveBeenCalled();
    expect(set).toEqual([
      [old.runId, 'failed', 'A nota não foi autorizada em 7 dias'],
    ]);
  });

  it('skips a note that will never be authorized, a missing one and a charge turned off', async () => {
    for (const status of ['rejected', 'cancelled', null]) {
      const { service, set, charges } = build([pending()], status);
      expect(await service.runPending()).toMatchObject({ skipped: 1 });
      expect(set[0][1]).toBe('skipped');
      expect(charges.create).not.toHaveBeenCalled();
    }
    const off = build([pending({ pixCharge: null })], 'authorized');
    expect(await off.service.runPending()).toMatchObject({ skipped: 1 });
    expect(off.charges.create).not.toHaveBeenCalled();
  });

  it('a refusal (no Pix account) fails the run with the code; an unexpected error is retried later', async () => {
    const refused = build([pending()], 'authorized');
    refused.charges.create.mockRejectedValueOnce(
      new ConflictException({
        code: 'PIX_ACCOUNT_MISSING',
        message: 'Connect a Pix account',
      }),
    );
    expect(await refused.service.runPending()).toMatchObject({ failed: 1 });
    expect(refused.set[0][1]).toBe('failed');
    expect(refused.set[0][2]).toContain('PIX_ACCOUNT_MISSING');

    const flaky = build([pending()], 'authorized');
    flaky.charges.create.mockRejectedValueOnce(new Error('ETIMEDOUT'));
    expect(await flaky.service.runPending()).toMatchObject({ waiting: 1 });
    expect(flaky.set).toEqual([]);
  });

  it('reads every page of pending charges', async () => {
    const items = Array.from({ length: 100 }, () => pending());
    const { service } = build(items, 'authorized');
    const listSpy = jest.spyOn(
      (service as unknown as { repo: { listPendingCharges: jest.Mock } }).repo,
      'listPendingCharges',
    );
    expect(await service.runPending()).toMatchObject({ created: 100 });
    expect(listSpy).toHaveBeenCalledTimes(2);
    expect(listSpy).toHaveBeenLastCalledWith(100, items[99].runId);
  });
});
