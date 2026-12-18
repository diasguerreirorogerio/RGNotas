import { cashDifference, cashTotals, type CashSession } from './cash-session';

const cash = (amount: string, change = '0.00') => ({
  status: 'authorized' as const,
  total: amount,
  number: 1,
  payment: {
    payments: [{ tPag: '01', amount }],
    change,
  } as never,
});

describe('cash session totals', () => {
  it('adds the float, the cash sales and the supplies, and takes out the withdrawals', () => {
    const { totals, sales } = cashTotals(
      '100.00',
      [cash('50.00', '5.00'), cash('20.00')],
      [
        { kind: 'supply', amount: '30.00' },
        { kind: 'withdrawal', amount: '80.00' },
      ],
    );
    expect(sales.sold.count).toBe(2);
    expect(totals).toEqual({
      openingFloat: '100.00',
      supplies: '30.00',
      withdrawals: '80.00',
      salesCash: '65.00',
      expectedCash: '115.00',
    });
  });

  it('expects only the float when nothing happened', () => {
    expect(cashTotals('0', [], []).totals.expectedCash).toBe('0.00');
  });

  it('gives the difference only once closed', () => {
    const open = {
      countedCash: null,
      expectedCash: null,
    } as unknown as CashSession;
    expect(cashDifference(open)).toBeNull();
    expect(
      cashDifference({
        ...open,
        countedCash: '110.00',
        expectedCash: '115.00',
      }),
    ).toBe('-5.00');
  });
});
