import type { AuthContext } from '@/modules/auth/auth-context';
import { executionEnvironment } from '@/modules/auth/execution-environment.guard';
import type { CertificateService } from '@/modules/certificate/application/certificate.service';

export const CERTIFICATE_EXPIRING_TOOL = {
  name: 'certificate_expiring',
  description:
    'Companies of the connected environment whose A1 digital certificate expires within 30 days or has already expired, soonest first, with the expiry date and the days left (negative once expired). Use it to answer "algum certificado vai vencer?". An empty list means every certificate is good for more than 30 days. To renew, the person uploads the new certificate with certificate_upload.',
  inputSchema: { type: 'object', properties: {} },
} as const;

export function createCertificateExpiringHandler(
  certificates: Pick<CertificateService, 'needingRenewal'>,
) {
  return async function certificateExpiringHandler(
    _params: unknown,
    ctx: AuthContext,
  ) {
    const rows = await certificates.needingRenewal(
      ctx.activeTenantId,
      executionEnvironment(ctx),
    );
    return {
      companies: rows.map((row) => ({
        company_id: row.companyId,
        company_name: row.companyName,
        valid_until: row.validUntil.toISOString(),
        days_left: row.daysLeft,
        expired: row.expired,
      })),
    };
  };
}
