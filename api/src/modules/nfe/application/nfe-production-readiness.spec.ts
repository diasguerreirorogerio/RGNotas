import { Company } from '@/modules/company/domain/company';
import type { NfeSettings } from '@/modules/company/domain/nfe-settings';
import {
  nfeProductionReadiness,
  type HomologationTests,
  type ReadinessInput,
} from './nfe-production-readiness';

const tenantId = '11111111-1111-4111-8111-111111111111';

const company = (state: string) =>
  Company.create(
    {
      legalName: 'Empresa Teste LTDA',
      taxId: '11222333000181',
      taxRegime: 'Simples Nacional',
      municipalityCode: '5208707',
      address: {
        street: 'Rua A',
        number: '10',
        district: 'Centro',
        state,
        zip: '74000000',
      },
    },
    tenantId,
  );

const settings = {
  stateRegistration: '101010101',
  crt: 1,
  registrationCheck: {
    status: 'ready',
    checkedAt: new Date(),
    stateRegistration: '101010101',
  },
} as unknown as NfeSettings;

const allTests: HomologationTests = {
  nfeAuthorized: 2,
  nfeCancelled: 1,
  nfeCorrected: 1,
  nfceAuthorized: 3,
  nfceCancelled: 1,
  voided: 1,
};

function input(overrides: Partial<ReadinessInput> = {}): ReadinessInput {
  const live = company('SP');
  live.markReady();
  return {
    productionEnabled: true,
    accountReleasedAt: new Date('2026-12-10T12:00:00Z'),
    liveCompany: live,
    liveSettings: settings,
    tests: allTests,
    uf: 'SP',
    ...overrides,
  };
}

const status = (
  result: ReturnType<typeof nfeProductionReadiness>,
  id: string,
) => result.items.find((item) => item.id === id)?.status;

describe('nfeProductionReadiness', () => {
  it('is ready for both models when every item is done', () => {
    const result = nfeProductionReadiness(input());
    expect(result).toMatchObject({ nfeReady: true, nfceReady: true });
    expect(result.items.every((item) => item.status === 'ok')).toBe(true);
  });

  it('holds both models while the platform switch or the account release is off', () => {
    for (const overrides of [
      { productionEnabled: false },
      { accountReleasedAt: null },
    ]) {
      const result = nfeProductionReadiness(input(overrides));
      expect(result).toMatchObject({ nfeReady: false, nfceReady: false });
    }
  });

  it('lists each homologação test per model, and the inutilização never holds a model back', () => {
    const result = nfeProductionReadiness(
      input({
        tests: { ...allTests, nfeCorrected: 0, nfceCancelled: 0, voided: 0 },
      }),
    );
    expect(status(result, 'nfe_corrected')).toBe('pending');
    expect(status(result, 'nfce_cancelled')).toBe('pending');
    expect(status(result, 'numbers_voided')).toBe('pending');
    expect(result).toMatchObject({ nfeReady: false, nfceReady: false });

    const onlyVoided = nfeProductionReadiness(
      input({ tests: { ...allTests, voided: 0 } }),
    );
    expect(onlyVoided).toMatchObject({ nfeReady: true, nfceReady: true });
  });

  it('asks for the production company, its data and its certificate', () => {
    const result = nfeProductionReadiness(
      input({ liveCompany: null, liveSettings: null }),
    );
    expect(status(result, 'live_company')).toBe('pending');
    expect(status(result, 'live_company_data')).toBe('pending');
    expect(status(result, 'certificate')).toBe('pending');
    expect(status(result, 'state_registration')).toBe('pending');
  });

  it('in GO the NFC-e QR Code must be confirmed by hand, so only the NF-e is ready', () => {
    const live = company('GO');
    live.markReady();
    const result = nfeProductionReadiness(
      input({ liveCompany: live, uf: 'GO' }),
    );
    expect(status(result, 'nfce_qr_code')).toBe('manual');
    expect(result).toMatchObject({ nfeReady: true, nfceReady: false });
  });

  it('a UF with no production NFC-e addresses holds the NFC-e only', () => {
    const result = nfeProductionReadiness(input({ uf: 'AC' }));
    expect(status(result, 'nfce_qr_code')).toBe('pending');
    expect(result).toMatchObject({ nfeReady: true, nfceReady: false });
  });
});
