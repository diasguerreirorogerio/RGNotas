import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CteDistributionClient,
  type CteDistributionAnswer,
} from '@/infra/external/cte/cte-distribution';
import { UF_TABLE } from '@/infra/external/nfe/sefaz/uf';
import { createSefazSoapClient } from '@/modules/nfe/application/sefaz-soap-client.factory';
import { NfeSefazAccess } from '@/modules/nfe/application/nfe-sefaz-access';
import { GovRouteSelector } from '@/modules/portal-reachability/gov-route.selector';
import { RecipientCertificateError } from '@/modules/purchase-notes/domain/recipient-certificate.error';
import {
  FreightNotesGateway,
  type FreightCompany,
} from '../domain/freight-note';

/**
 * The CT-e distribution of the Ambiente Nacional, with the company's A1 certificate (decrypted in
 * memory for one call, never logged). With the NF-e simulator a test company never leaves: there
 * is nothing to distribute.
 */
@Injectable()
export class SefazFreightNotesGateway extends FreightNotesGateway {
  private readonly client: CteDistributionClient;

  constructor(
    private readonly access: NfeSefazAccess,
    config: ConfigService,
    @Optional() routes?: GovRouteSelector,
  ) {
    super();
    this.client = new CteDistributionClient(
      createSefazSoapClient(routes),
      config.get<number>('NFE_SEFAZ_TIMEOUT_MS') ?? 30_000,
    );
  }

  async distribute(
    company: FreightCompany,
    ultNsu: string,
  ): Promise<CteDistributionAnswer> {
    if (this.access.isSimulated(company.environment))
      return { kind: 'empty', ultNsu, maxNsu: ultNsu };
    let certificate;
    try {
      certificate = await this.access.certificate(
        company.companyId,
        company.tenantId,
        company.environment,
      );
    } catch (error) {
      throw new RecipientCertificateError(error);
    }
    return this.client.distribute(
      {
        tpAmb: this.access.tpAmb(company.environment),
        cUFAutor: UF_TABLE[company.uf].cUF,
        cnpj: company.cnpj,
      },
      ultNsu,
      certificate,
    );
  }
}
