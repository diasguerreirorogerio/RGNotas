import type { AuthContext } from '@/modules/auth/auth-context';
import { createCertificateExpiringHandler } from './certificate-expiring.tool';

describe('certificate_expiring tool', () => {
  it('lists the companies whose certificate needs renewal, in the connected environment', async () => {
    const needingRenewal = jest.fn().mockResolvedValue([
      {
        companyId: 'c1',
        companyName: 'Acme',
        validUntil: new Date('2026-12-10T00:00:00.000Z'),
        daysLeft: 6,
        expired: false,
      },
    ]);
    const handler = createCertificateExpiringHandler({ needingRenewal });
    const ctx = {
      activeTenantId: 't1',
      tenantId: 't1',
      executionEnvironment: 'live',
    } as unknown as AuthContext;

    await expect(handler({}, ctx)).resolves.toEqual({
      companies: [
        {
          company_id: 'c1',
          company_name: 'Acme',
          valid_until: '2026-12-10T00:00:00.000Z',
          days_left: 6,
          expired: false,
        },
      ],
    });
    expect(needingRenewal).toHaveBeenCalledWith('t1', 'live');
  });
});
