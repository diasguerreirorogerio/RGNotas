import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  SefazDistributionClient,
  type AwarenessAnswer,
  type DistributionAnswer,
  type DistributionQuery,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import { dhEmiFor, UF_TABLE } from '@/infra/external/nfe/sefaz/uf';
import {
  buildAwarenessEvent,
  buildManifestationEvent,
  type BuiltEvent,
} from '@/modules/nfe/domain/builder/env-evento.builder';
import { createSefazSoapClient } from '@/modules/nfe/application/sefaz-soap-client.factory';
import { NfeSefazAccess } from '@/modules/nfe/application/nfe-sefaz-access';
import { GovRouteSelector } from '@/modules/portal-reachability/gov-route.selector';
import { RecipientCertificateError } from '../domain/recipient-certificate.error';
import {
  PurchaseNotesGateway,
  type RecipientCompany,
} from '../domain/purchase-notes.gateway';
import type { PurchaseNoteManifestation } from '../domain/purchase-note';

/**
 * The real Ambiente Nacional, with the A1 certificate of the company (decrypted in memory for one
 * call, never logged). With `NFE_TEST_PROVIDER=fake` a test company never leaves: the simulator has
 * no notes to distribute, and the ciência is answered as registered.
 */
@Injectable()
export class SefazPurchaseNotesGateway extends PurchaseNotesGateway {
  private readonly client: SefazDistributionClient;

  constructor(
    private readonly access: NfeSefazAccess,
    config: ConfigService,
    @Optional() routes?: GovRouteSelector,
  ) {
    super();
    this.client = new SefazDistributionClient(
      createSefazSoapClient(routes),
      config.get<number>('NFE_SEFAZ_TIMEOUT_MS') ?? 30_000,
    );
  }

  private query(company: RecipientCompany): DistributionQuery {
    return {
      tpAmb: this.access.tpAmb(company.environment),
      cUFAutor: UF_TABLE[company.uf].cUF,
      cnpj: company.cnpj,
    };
  }

  private async certificate(company: RecipientCompany) {
    try {
      return await this.access.certificate(
        company.companyId,
        company.tenantId,
        company.environment,
      );
    } catch (error) {
      throw new RecipientCertificateError(error);
    }
  }

  async distribute(
    company: RecipientCompany,
    ultNsu: string,
  ): Promise<DistributionAnswer> {
    if (this.access.isSimulated(company.environment))
      return { kind: 'empty', ultNsu, maxNsu: ultNsu };
    return this.client.distribute(
      this.query(company),
      ultNsu,
      await this.certificate(company),
    );
  }

  async consultKey(
    company: RecipientCompany,
    accessKey: string,
  ): Promise<DistributionAnswer> {
    if (this.access.isSimulated(company.environment))
      return { kind: 'empty', ultNsu: '0', maxNsu: '0' };
    return this.client.consultKey(
      this.query(company),
      accessKey,
      await this.certificate(company),
    );
  }

  async consultNsu(
    company: RecipientCompany,
    nsu: string,
  ): Promise<DistributionAnswer> {
    if (this.access.isSimulated(company.environment))
      return { kind: 'empty', ultNsu: '0', maxNsu: '0' };
    return this.client.consultNsu(
      this.query(company),
      nsu,
      await this.certificate(company),
    );
  }

  async sendAwareness(
    company: RecipientCompany,
    accessKey: string,
  ): Promise<AwarenessAnswer> {
    return this.sendEvent(company, (tpAmb) =>
      buildAwarenessEvent({
        accessKey,
        cnpj: company.cnpj,
        tpAmb,
        dhEvento: dhEmiFor(company.uf, new Date()),
      }),
    );
  }

  async sendManifestation(
    company: RecipientCompany,
    accessKey: string,
    kind: PurchaseNoteManifestation,
    reason: string | null,
  ): Promise<AwarenessAnswer> {
    return this.sendEvent(company, (tpAmb) =>
      buildManifestationEvent({
        accessKey,
        cnpj: company.cnpj,
        tpAmb,
        dhEvento: dhEmiFor(company.uf, new Date()),
        kind,
        justification: reason ?? undefined,
      }),
    );
  }

  /** A recipient event to the Ambiente Nacional; the simulator registers it without leaving. */
  private async sendEvent(
    company: RecipientCompany,
    build: (tpAmb: ReturnType<NfeSefazAccess['tpAmb']>) => BuiltEvent,
  ): Promise<AwarenessAnswer> {
    if (this.access.isSimulated(company.environment))
      return { kind: 'registered', cStat: '135' };
    const certificate = await this.certificate(company);
    const tpAmb = this.access.tpAmb(company.environment);
    const built = build(tpAmb);
    const signed = this.access.sign(
      built.xml,
      certificate,
      company.environment,
      built.referenceTag,
    );
    return this.client.sendAwareness(tpAmb, signed, certificate);
  }
}
