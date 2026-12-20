import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import { CompanyService } from '@/modules/company/application/company.service';
import {
  hashDownloadToken,
  isDownloadTokenShape,
  newDownloadToken,
} from '@/modules/download-links/download-token';
import { DownloadLinkService } from '@/modules/download-links/download-link.service';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  CustomerPortalRepository,
  type PortalCustomerData,
  type PortalDocument,
} from './domain/customer-portal';

/** How far back the page goes, and how many notes it lists at most. */
const MONTHS_BACK = 24;
const MAX_DOCUMENTS = 60;

export interface PortalPageDocument extends PortalDocument {
  /** Permanent download addresses of the note (the same as in its e-mail). */
  pdf: string;
  xml: string;
}

export interface PortalPage extends Omit<PortalCustomerData, 'documents'> {
  environment: ExecutionEnvironment;
  documents: PortalPageDocument[];
}

/**
 * The page of one customer of one company, opened by a link without signing in: the notes issued
 * to their CPF or CNPJ, with the PDF and the XML, and what is still open with the Pix or the boleto
 * already made. The link is permanent until the company makes a new one, which revokes the old.
 */
@Injectable()
export class CustomerPortalService {
  constructor(
    private readonly links: CustomerPortalRepository,
    private readonly cipher: SecretsCipherService,
    private readonly config: ConfigService,
    private readonly companies: CompanyService,
    private readonly downloads: DownloadLinkService,
  ) {}

  /** The address of the customer's page, creating it when there is none (or replacing it on `renew`). */
  async linkFor(
    tenantId: string,
    environment: ExecutionEnvironment,
    companyId: string,
    taxId: string,
    renew = false,
  ): Promise<{ url: string }> {
    // Throws not found when the company is not of the workspace and environment.
    await this.companies.findById(companyId, tenantId, environment);
    if (renew) await this.links.revokeActive(tenantId, companyId, taxId);
    const existing = await this.links.findActive(tenantId, companyId, taxId);
    if (existing)
      return { url: this.url(this.cipher.decrypt(existing.tokenCiphertext)) };
    const token = newDownloadToken();
    const stored = await this.links.insert({
      tenantId,
      environment,
      companyId,
      taxId,
      tokenHash: hashDownloadToken(token),
      tokenCiphertext: this.cipher.encrypt(token),
    });
    if (stored) return { url: this.url(token) };
    const winner = await this.links.findActive(tenantId, companyId, taxId);
    if (!winner) throw new Error('Customer page link could not be created');
    return { url: this.url(this.cipher.decrypt(winner.tokenCiphertext)) };
  }

  /** What the page shows, or null for an unknown, malformed or revoked token. */
  async page(
    token: string,
    now: Date = new Date(),
  ): Promise<PortalPage | null> {
    if (!isDownloadTokenShape(token)) return null;
    const link = await this.links.findActiveByTokenHash(
      hashDownloadToken(token),
    );
    if (!link) return null;
    const since = new Date(now);
    since.setUTCMonth(since.getUTCMonth() - MONTHS_BACK);
    const data = await this.links.customerData(link, since, MAX_DOCUMENTS);
    if (!data) return null;
    const documents: PortalPageDocument[] = [];
    for (const doc of data.documents) {
      const urls = await this.downloads.urlsFor({
        tenantId: link.tenantId,
        environment: link.environment,
        kind: doc.kind,
        invoiceId: doc.id,
      });
      documents.push({ ...doc, pdf: urls.pdf, xml: urls.xml });
    }
    return { ...data, environment: link.environment, documents };
  }

  private url(token: string): string {
    const origin = this.config.get<string>('PUBLIC_API_URL');
    if (!origin)
      throw new Error('PUBLIC_API_URL is required to build the customer page');
    return `${new URL(origin).origin}/c/${token}`;
  }
}
