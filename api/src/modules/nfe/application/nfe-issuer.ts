import { EMITTER_APP_VERSION } from '@/shared/fiscal/emitter-app-version';
import type { ConfigService } from '@nestjs/config';
import { UF_TABLE, isUf } from '@/infra/external/nfe/sefaz/uf';
import type { Company } from '@/modules/company/domain/company';
import type { NfeSettings } from '@/modules/company/domain/nfe-settings';
import type { Uf } from '@/modules/fiscal-core/domain/ports/authority.port';
import type { NfeRespTec } from '../domain/builder/context';
import type { NfeIbsCbsSimples, NfeIssuer } from '../domain/nfe-draft';
import { nfeConfigurationError } from './nfe-errors';

/** The issuer as the XML needs it. `settings` and the address were already checked by the preconditions. */
export function nfeIssuerOf(
  company: Company,
  settings: NfeSettings | null,
): NfeIssuer & { uf: Uf } {
  const uf = company.addressState?.trim().toUpperCase() ?? '';
  if (!settings || !isUf(uf) || !company.addressCity?.trim())
    throw nfeConfigurationError({
      code: 'COMPANY_NFE_INCOMPLETE',
      message: 'Complete o cadastro da empresa para emitir NF-e',
      details: { missing: ['address_city'] },
    });
  return {
    cnpj: company.taxId.replace(/[.\s/-]/g, '').toUpperCase(),
    legalName: company.legalName,
    tradeName: company.tradeName ?? null,
    uf,
    cUF: UF_TABLE[uf].cUF,
    stateRegistration: settings.stateRegistration ?? '',
    crt: settings.crt,
    ibsCbsSimples: ibsCbsSimplesOf(settings),
    address: {
      street: company.addressStreet ?? '',
      number: company.addressNumber ?? '',
      complement: company.addressComplement ?? null,
      district: company.addressDistrict ?? '',
      zip: (company.addressZip ?? '').replace(/\D/g, ''),
      cityCode: company.municipalityCode ?? '',
      city: company.addressCity,
      state: uf,
    },
  };
}

/** The IBS/CBS of the Simples the company turned on: only CRT 1 and only with both rates. */
function ibsCbsSimplesOf(settings: NfeSettings): NfeIbsCbsSimples | null {
  const { ibsCbsSimples, crt, cAtivSN, pIBSSN, pCBSSN } = settings;
  if (!ibsCbsSimples || crt !== 1 || pIBSSN === null || pCBSSN === null)
    return null;
  return { cAtivSN, pIBSSN, pCBSSN };
}

/** `verProc` (at most 20 characters): only the app version, never a product name. */
export function nfeVerProc(config: ConfigService): string {
  const version = config.get<string>('APP_VERSION')?.trim();
  return (version || EMITTER_APP_VERSION).slice(0, 20);
}

/** CBS of `gIBSCBS` by year from the settings: only 2027 (`NFE_GIBSCBS_PCBS_2027`) for now. */
export function nfeCbsRatesByYear(
  config: ConfigService,
): Record<string, string> {
  const pCBS2027 = config.get<string>('NFE_GIBSCBS_PCBS_2027')?.trim();
  return pCBS2027 ? { '2027': pCBS2027 } : {};
}

/** Whether `gIBSCBS` goes in the IBS/CBS of the Simples (`NFE_SIMPLES_GIBSCBS`, `omit` by default). */
export function nfeSimplesGIbsCbs(config: ConfigService): boolean {
  return config.get<string>('NFE_SIMPLES_GIBSCBS') === 'send';
}

/** Whether the valor líquido of the NT 2026.008 goes in the XML (`NFE_NET_VALUE`, `omit` by default). */
export function nfeNetValue(config: ConfigService): boolean {
  return config.get<string>('NFE_NET_VALUE') === 'send';
}

/** The four NFE_RESP_TEC_* settings, or nothing when any is empty. */
export function nfeRespTec(config: ConfigService): NfeRespTec | null {
  const get = (key: string) => config.get<string>(key)?.trim() ?? '';
  const tec: NfeRespTec = {
    cnpj: get('NFE_RESP_TEC_CNPJ'),
    contact: get('NFE_RESP_TEC_CONTACT'),
    email: get('NFE_RESP_TEC_EMAIL'),
    phone: get('NFE_RESP_TEC_PHONE'),
  };
  return Object.values(tec).every(Boolean) ? tec : null;
}
