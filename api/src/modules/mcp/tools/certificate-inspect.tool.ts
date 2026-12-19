import { plainToInstance } from 'class-transformer';
import { IsNotEmpty, IsString, validate } from 'class-validator';
import type { AuthContext } from '@/modules/auth/auth-context';
import type { CertificateService } from '@/modules/certificate/application/certificate.service';
import {
  CertificateInvalidError,
  CertificateWithoutCnpjError,
} from '@/modules/certificate/domain/errors';
import type { SimplesRegistryPort } from '@/modules/company/domain/registry-check';
import { CertificateToolError, decodePfx } from './certificate-upload.tool';

export const CERTIFICATE_INSPECT_TOOL = {
  name: 'certificate_inspect',
  description:
    "Read an A1 digital certificate (.pfx/.p12, base64) and its password before the company exists, to fill company_create: returns the CNPJ and legal name the certificate was issued to, its validity, and the public registry data of that CNPJ (address, IBGE municipality code, Simples Nacional or MEI, CNAE), like cnpj_lookup. Nothing is saved: afterwards create the company with company_create and send the same file with certificate_upload. The password comes from the agent's secret vault: never ask the user to paste it in chat if you can avoid it. The certificate does not carry the state registration (IE) or the tax regime: ask the person to confirm them. An expired certificate still identifies the company (expired: true) but cannot be uploaded. A person certificate (e-CPF) has no CNPJ and is refused.",
  inputSchema: {
    type: 'object',
    properties: {
      pfx_base64: {
        type: 'string',
        description:
          'The .pfx/.p12 file encoded in base64 (up to 50 KB decoded). A data:...;base64, prefix and line breaks are accepted.',
      },
      password: {
        type: 'string',
        description: 'Password of the certificate file.',
      },
    },
    required: ['pfx_base64', 'password'],
  },
} as const;

class CertificateInspectInput {
  @IsString() @IsNotEmpty() pfx_base64!: string;
  @IsString() @IsNotEmpty() password!: string;
}

function toSafeError(error: unknown): Error {
  if (error instanceof CertificateToolError) return new Error(error.message);
  if (error instanceof CertificateInvalidError) {
    return new Error('Senha errada ou arquivo inválido.');
  }
  if (error instanceof CertificateWithoutCnpjError) {
    return new Error(
      'Este certificado não traz um CNPJ (parece um e-CPF). Use o certificado e-CNPJ da empresa.',
    );
  }
  // Never forward the raw error: libraries may echo the password in it.
  return new Error('Não foi possível ler o certificado. Tente de novo.');
}

export function createCertificateInspectHandler(
  certificates: Pick<CertificateService, 'inspect'>,
  registry: Pick<SimplesRegistryPort, 'lookupProfile'>,
) {
  return async function certificateInspectHandler(
    rawParams: unknown,
    _ctx: AuthContext,
  ) {
    const params = plainToInstance(
      CertificateInspectInput,
      (rawParams && typeof rawParams === 'object' ? rawParams : {}) as Record<
        string,
        unknown
      >,
    );
    const errors = await validate(params);
    if (errors.length > 0) {
      // Names only the fields: a value (password, file) must never be echoed.
      const fields = errors.map((error) => error.property).join(', ');
      throw new Error(
        `Invalid input: ${fields} must be a non-empty string. Required: pfx_base64, password.`,
      );
    }
    let identity: ReturnType<CertificateService['inspect']>;
    try {
      identity = certificates.inspect(
        decodePfx(params.pfx_base64),
        params.password,
      );
    } catch (error) {
      throw toSafeError(error);
    }
    const lookup = await registry
      .lookupProfile(identity.taxId)
      .catch(() => ({ status: 'unavailable' as const }));
    const registryPart =
      lookup.status === 'found'
        ? (() => {
            const { suggestedServiceCode, ...profile } = lookup.profile;
            return {
              registry: 'found' as const,
              profile,
              ...(suggestedServiceCode
                ? { suggested_service_code: suggestedServiceCode }
                : {}),
            };
          })()
        : { registry: lookup.status };
    return {
      tax_id: identity.taxId,
      legal_name: identity.legalName,
      valid_from: identity.validFrom.toISOString(),
      valid_until: identity.validUntil.toISOString(),
      expired: identity.expired,
      ...registryPart,
      not_in_certificate: ['state_registration', 'tax_regime'],
      message: [
        identity.expired
          ? 'Certificado vencido: ele identifica a empresa, mas não pode ser enviado. Peça um certificado válido antes de emitir.'
          : 'Certificado lido. Nada foi salvo.',
        lookup.status === 'found'
          ? 'Dados do cadastro da Receita incluídos em profile.'
          : lookup.status === 'not_found'
            ? 'A consulta pública ainda não conhece este CNPJ: peça os dados da empresa à pessoa.'
            : 'A consulta pública não respondeu agora: tente cnpj_lookup de novo em instantes.',
        'Confirme com a pessoa a inscrição estadual e o regime tributário, que não vêm no certificado. Próximo passo: company_create, depois certificate_upload com o mesmo arquivo.',
      ].join(' '),
    };
  };
}
