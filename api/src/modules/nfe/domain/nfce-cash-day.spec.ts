import { summarizeCashDay, type CashDayNote } from './nfce-cash-day';

const note = (over: Partial<CashDayNote>): CashDayNote => ({
  status: 'authorized',
  total: '10.00',
  number: 1,
  payment: { payments: [{ tPag: '17', amount: '10.00' }], change: '0.00' },
  ...over,
});

describe('summarizeCashDay', () => {
  it('adds the sold notes by payment means, with the change out of the drawer', () => {
    const out = summarizeCashDay([
      note({
        number: 10,
        total: '45.00',
        payment: {
          payments: [{ tPag: '01', amount: '50.00' }],
          change: '5.00',
        },
      }),
      note({ number: 11, total: '10.00' }),
      note({
        number: 12,
        total: '30.00',
        payment: {
          payments: [
            { tPag: '01', amount: '10.00' },
            { tPag: '04', amount: '20.00' },
          ],
          change: '0.00',
        },
      }),
      note({ status: 'contingency_pending', number: 13, total: '0.10' }),
    ]);
    expect(out.sold).toEqual({ count: 4, total: '85.10' });
    expect(out.offline).toEqual({ count: 1, total: '0.10' });
    expect(out.byMeans).toEqual([
      { tPag: '01', count: 2, amount: '60.00' },
      { tPag: '04', count: 1, amount: '20.00' },
      { tPag: '17', count: 2, amount: '20.00' },
    ]);
    expect(out.change).toBe('5.00');
    expect(out.cashInDrawer).toBe('55.00');
    expect([out.firstNumber, out.lastNumber]).toEqual([10, 13]);
  });

  it('keeps cancelled, pending and refused notes out of the sales', () => {
    const out = summarizeCashDay([
      note({ status: 'cancelled', total: '20.00' }),
      note({ status: 'cancelling', total: '1.00' }),
      note({ status: 'processing', total: '7.00' }),
      note({ status: 'manual_review', total: '3.00' }),
      note({ status: 'rejected' }),
      note({ status: 'discarded' }),
    ]);
    expect(out.sold).toEqual({ count: 0, total: '0.00' });
    expect(out.byMeans).toEqual([]);
    expect(out.cancelled).toEqual({ count: 2, total: '21.00' });
    expect(out.pending).toEqual({ count: 2, total: '10.00' });
    expect(out.notIssued).toBe(2);
    expect(out.cashInDrawer).toBe('0.00');
    expect(out.firstNumber).toBeNull();
  });

  it('an empty day is all zeros', () => {
    expect(summarizeCashDay([])).toMatchObject({
      sold: { count: 0, total: '0.00' },
      change: '0.00',
      notIssued: 0,
    });
  });
});
