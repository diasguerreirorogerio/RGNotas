import {
  addDays,
  storeCreditCents,
} from '@/modules/nfe/domain/nfe-store-credit.port';
import type { NfeDocumentProps } from '@/modules/nfe/domain/nfe-document';
import { availableCents, fitsCredit } from './store-credit';

describe('store credit', () => {
  it('sums only the crédito loja payments of a note', () => {
    const note = {
      payment: {
        payments: [
          { tPag: '01', amount: '20.00' },
          { tPag: '05', amount: '79.90' },
          { tPag: '05', amount: '0.10' },
        ],
        change: '0.00',
      },
    } as Pick<NfeDocumentProps, 'payment'>;
    expect(storeCreditCents(note)).toBe(8000);
    expect(
      storeCreditCents({
        payment: { payments: [{ tPag: '17', amount: '5' }], change: '0' },
      }),
    ).toBe(0);
  });

  it('adds calendar days across months and years', () => {
    expect(addDays('2026-12-20', 30)).toBe('2027-01-19');
    expect(addDays('2027-02-27', 2)).toBe('2027-03-01');
  });

  it('says what still fits the limit, and nothing without a limit', () => {
    expect(availableCents(50000, 12000)).toBe(38000);
    expect(availableCents(10000, 12000)).toBe(0);
    expect(availableCents(null, 0)).toBeNull();
    expect(fitsCredit({ limitCents: 50000, openCents: 12000 }, 38000)).toBe(
      true,
    );
    expect(fitsCredit({ limitCents: 50000, openCents: 12000 }, 38001)).toBe(
      false,
    );
    expect(fitsCredit({ limitCents: null, openCents: 0 }, 1)).toBe(false);
  });
});
