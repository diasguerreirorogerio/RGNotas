import type { AuthContext } from '@/modules/auth/auth-context';
import {
  CertificateInvalidError,
  CertificateWithoutCnpjError,
} from '@/modules/certificate/domain/errors';
import type { CnpjProfile } from '@/modules/company/domain/registry-check';
import { createCertificateInspectHandler } from './certificate-inspect.tool';

const PASSWORD = 'S3nh@-Secreta-123';
const PFX = Buffer.from('PFX-MARKER-0123456789-abcdefghijklmnop-end');
const PFX_B64 = PFX.toString('base64');
const ctx = { tenantId: 't', scope: 'nfse:certificates' } as AuthContext;

const profile: CnpjProfile = {
  legalName: 'EMPRESA TESTE LTDA',
  tradeName: 'TESTE',
  address: {
    zip: '74000000',
    street: 'RUA 1',
    number: '10',
    complement: '',
    district: 'CENTRO',
    city: 'GOIANIA',
    state: 'GO',
  },
  municipalityCode: '5208707',
  openingDate: null,
  simples: true,
  mei: false,
  active: true,
  situation: 'ATIVA',
  cnae: null,
  secondaryCnaes: [],
  suggestedServiceCode: { code: '010101', description: 'Análise' },
};

const identity = {
  taxId: '11222333000181',
  legalName: 'EMPRESA TESTE LTDA',
  validFrom: new Date('2026-01-01T00:00:00Z'),
  validUntil: new Date('2027-01-01T00:00:00Z'),
  expired: false,
};

function make(
  inspect: jest.Mock = jest.fn().mockReturnValue(identity),
  lookupProfile: jest.Mock = jest
    .fn()
    .mockResolvedValue({ status: 'found', profile }),
) {
  return {
    handler: createCertificateInspectHandler({ inspect }, { lookupProfile }),
    inspect,
    lookupProfile,
  };
}

const leaks = (value: unknown) => {
  const text = value instanceof Error ? value.message : JSON.stringify(value);
  return text.includes(PASSWORD) || text.includes(PFX_B64);
};

describe('certificate_inspect', () => {
  it('reads the certificate and adds the registry data of its CNPJ', async () => {
    const { handler, inspect, lookupProfile } = make();
    const result = await handler(
      { pfx_base64: PFX_B64, password: PASSWORD },
      ctx,
    );
    expect(inspect).toHaveBeenCalledWith(PFX, PASSWORD);
    expect(lookupProfile).toHaveBeenCalledWith('11222333000181');
    expect(result).toMatchObject({
      tax_id: '11222333000181',
      legal_name: 'EMPRESA TESTE LTDA',
      valid_until: '2027-01-01T00:00:00.000Z',
      expired: false,
      registry: 'found',
      profile: { municipalityCode: '5208707', simples: true },
      suggested_service_code: { code: '010101', description: 'Análise' },
      not_in_certificate: ['state_registration', 'tax_regime'],
    });
    expect(leaks(result)).toBe(false);
  });

  it('still answers when the registry is down', async () => {
    const { handler } = make(
      undefined,
      jest.fn().mockResolvedValue({ status: 'unavailable' }),
    );
    const result = await handler(
      { pfx_base64: PFX_B64, password: PASSWORD },
      ctx,
    );
    expect(result).toMatchObject({
      tax_id: '11222333000181',
      registry: 'unavailable',
    });
    expect(result).not.toHaveProperty('profile');
  });

  it('flags an expired certificate', async () => {
    const { handler } = make(
      jest.fn().mockReturnValue({ ...identity, expired: true }),
    );
    const result = await handler(
      { pfx_base64: PFX_B64, password: PASSWORD },
      ctx,
    );
    expect(result.expired).toBe(true);
    expect(result.message).toContain('vencido');
  });

  it.each([
    [
      'wrong password',
      new CertificateInvalidError(`bad mac ${PASSWORD}`),
      'Senha errada',
    ],
    ['e-CPF', new CertificateWithoutCnpjError(), 'e-CPF'],
    [
      'unknown error carrying the password',
      new Error(`boom ${PASSWORD} ${PFX_B64}`),
      'Não foi possível ler',
    ],
  ])('never leaks the password or the file: %s', async (_name, error, text) => {
    const { handler, lookupProfile } = make(
      jest.fn().mockImplementation(() => {
        throw error;
      }),
    );
    const failure = await handler(
      { pfx_base64: PFX_B64, password: PASSWORD },
      ctx,
    ).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain(text);
    expect(leaks(failure)).toBe(false);
    expect(lookupProfile).not.toHaveBeenCalled();
  });

  it('names only the missing fields on invalid input', async () => {
    const { handler, inspect } = make();
    const failure = await handler(
      { pfx_base64: PFX_B64, password: { nested: PASSWORD } },
      ctx,
    ).catch((e: unknown) => e);
    expect((failure as Error).message).toContain('password');
    expect(leaks(failure)).toBe(false);
    expect(inspect).not.toHaveBeenCalled();
  });

  it('refuses a file that is not base64', async () => {
    const { handler, inspect } = make();
    await expect(
      handler({ pfx_base64: 'não é base64!', password: PASSWORD }, ctx),
    ).rejects.toThrow('base64');
    expect(inspect).not.toHaveBeenCalled();
  });
});
