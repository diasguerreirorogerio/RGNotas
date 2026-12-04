import { currentPriceLock, priceLockFor } from './price-lock';

const billing = { lockedMonthlyCents: 5990, lockedAnnualMonthlyCents: 4190 };

describe('priceLockFor', () => {
  it('applies only to the plan the workspace already has', () => {
    expect(priceLockFor(billing, 'solo', 'solo')).toEqual({
      monthlyCents: 5990,
      annualMonthlyCents: 4190,
    });
    expect(priceLockFor(billing, 'solo', 'equipe')).toBeNull();
    expect(priceLockFor(null, 'solo', 'solo')).toBeNull();
    expect(
      priceLockFor(
        { lockedMonthlyCents: null, lockedAnnualMonthlyCents: null },
        'solo',
        'solo',
      ),
    ).toBeNull();
  });

  it('never fails a purchase when the state cannot be read', async () => {
    await expect(
      currentPriceLock(
        { current: jest.fn().mockRejectedValue(new Error('db')) },
        't',
        'solo',
      ),
    ).resolves.toBeNull();
    await expect(
      currentPriceLock(
        {
          current: jest
            .fn()
            .mockResolvedValue({ plan: { slug: 'solo' }, billing }),
        },
        't',
        'solo',
      ),
    ).resolves.toEqual({ monthlyCents: 5990, annualMonthlyCents: 4190 });
  });
});
