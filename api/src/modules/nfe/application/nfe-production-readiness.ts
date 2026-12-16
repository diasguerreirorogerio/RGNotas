import type { Company } from '@/modules/company/domain/company';
import { nfeReadinessMissing } from '@/modules/company/domain/nfe-readiness';
import type { NfeSettings } from '@/modules/company/domain/nfe-settings';
import { nfceSupported } from '@/infra/external/nfe/sefaz/supported-authorities';

/** What the company already did in homologação (the acceptance tests). */
export interface HomologationTests {
  nfeAuthorized: number;
  nfeCancelled: number;
  nfeCorrected: number;
  nfceAuthorized: number;
  nfceCancelled: number;
  voided: number;
}

export type ReadinessItemId =
  | 'platform_switch'
  | 'account_released'
  | 'live_company'
  | 'live_company_data'
  | 'certificate'
  | 'state_registration'
  | 'nfe_authorized'
  | 'nfe_cancelled'
  | 'nfe_corrected'
  | 'nfce_authorized'
  | 'nfce_cancelled'
  | 'numbers_voided'
  | 'nfce_qr_code';

/** ok: done. pending: still to do. manual: someone has to confirm it outside RGNotas. */
export type ReadinessStatus = 'ok' | 'pending' | 'manual';

export interface ReadinessItem {
  id: ReadinessItemId;
  status: ReadinessStatus;
  /** Null: both models. */
  model: 55 | 65 | null;
  /** Recommended, but it does not hold the model back. */
  optional?: boolean;
  details?: Record<string, unknown>;
}

export interface NfeProductionReadiness {
  /** All the required items of the NF-e (55) are ok. */
  nfeReady: boolean;
  /** All the required items of the NFC-e (65) are ok. */
  nfceReady: boolean;
  items: ReadinessItem[];
}

/**
 * UFs where RGNotas has the production NFC-e addresses but the QR Code it builds (v3, no CSC) is
 * not confirmed for production. For GO the secondary source marks production as v2 with CSC; see
 * `nfce-urls.ts`. Until someone confirms it with the SEFAZ, the item stays "manual".
 */
const NFCE_LIVE_QR_UNCONFIRMED = new Set(['GO']);

export interface ReadinessInput {
  productionEnabled: boolean;
  accountReleasedAt: Date | null;
  /** The same CNPJ/CPF registered in production, or null. */
  liveCompany: Company | null;
  liveSettings: NfeSettings | null;
  tests: HomologationTests;
  /** The UF of the company (from the live record, else the current one). */
  uf: string;
}

const done = (value: boolean): ReadinessStatus => (value ? 'ok' : 'pending');

/** The checklist before turning on NF-e and NFC-e production for one company. Pure. */
export function nfeProductionReadiness(
  input: ReadinessInput,
): NfeProductionReadiness {
  const { liveCompany: live, liveSettings: settings, tests } = input;
  const missing = live ? nfeReadinessMissing(live, settings) : [];
  const registration = settings?.registrationCheck?.status ?? null;
  const uf = input.uf.toUpperCase();
  const qr: ReadinessStatus = !nfceSupported(uf, 1)
    ? 'pending'
    : NFCE_LIVE_QR_UNCONFIRMED.has(uf)
      ? 'manual'
      : 'ok';
  const items: ReadinessItem[] = [
    {
      id: 'platform_switch',
      status: done(input.productionEnabled),
      model: null,
    },
    {
      id: 'account_released',
      status: done(input.accountReleasedAt !== null),
      model: null,
      ...(input.accountReleasedAt
        ? { details: { since: input.accountReleasedAt.toISOString() } }
        : {}),
    },
    { id: 'live_company', status: done(live !== null), model: null },
    {
      id: 'live_company_data',
      status: done(live !== null && missing.length === 0),
      model: null,
      ...(missing.length > 0 ? { details: { missing } } : {}),
    },
    {
      id: 'certificate',
      status: done(live?.status === 'ready'),
      model: null,
    },
    {
      id: 'state_registration',
      status: done(registration === 'ready'),
      model: null,
      details: { status: registration },
    },
    { id: 'nfe_authorized', status: done(tests.nfeAuthorized > 0), model: 55 },
    { id: 'nfe_cancelled', status: done(tests.nfeCancelled > 0), model: 55 },
    { id: 'nfe_corrected', status: done(tests.nfeCorrected > 0), model: 55 },
    {
      id: 'nfce_authorized',
      status: done(tests.nfceAuthorized > 0),
      model: 65,
    },
    { id: 'nfce_cancelled', status: done(tests.nfceCancelled > 0), model: 65 },
    {
      id: 'numbers_voided',
      status: done(tests.voided > 0),
      model: null,
      optional: true,
    },
    { id: 'nfce_qr_code', status: qr, model: 65, details: { uf } },
  ];
  const ready = (model: 55 | 65) =>
    items
      .filter((i) => !i.optional && (i.model === null || i.model === model))
      .every((i) => i.status === 'ok');
  return { nfeReady: ready(55), nfceReady: ready(65), items };
}
