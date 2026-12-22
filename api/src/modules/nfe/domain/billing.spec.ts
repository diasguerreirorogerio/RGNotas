import { billingFromStore, billingOf, storeBilling } from './billing';

describe('billing (installments of the NF-e)', () => {
  it('numbers the installments by due date and computes the invoice', () => {
    const billing = billingOf({
      discount: 5,
      installments: [
        { dueDate: '2027-03-01', amount: 50.5 },
        { dueDate: '2027-02-01', amount: 49.5 },
      ],
    });
    expect(billing).toEqual({
      invoiceNumber: null,
      originalCents: 10500,
      discountCents: 500,
      netCents: 10000,
      installments: [
        { number: '001', dueDate: '2027-02-01', cents: 4950 },
        { number: '002', dueDate: '2027-03-01', cents: 5050 },
      ],
    });
  });

  it('no installments is no billing', () => {
    expect(billingOf(undefined)).toBeUndefined();
    expect(billingOf({ installments: [] })).toBeUndefined();
  });

  it('stores money as text and reads it back the same', () => {
    const billing = billingOf({
      invoiceNumber: ' F-10 ',
      installments: [{ dueDate: '2027-02-01', amount: 10 }],
    })!;
    const stored = storeBilling(billing);
    expect(stored).toEqual({
      invoiceNumber: 'F-10',
      original: '10.00',
      discount: '0.00',
      net: '10.00',
      installments: [{ number: '001', dueDate: '2027-02-01', amount: '10.00' }],
    });
    expect(billingFromStore(stored)).toEqual(billing);
    expect(billingFromStore(undefined)).toBeUndefined();
  });
});
