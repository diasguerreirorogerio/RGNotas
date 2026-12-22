import { CustomerPortalService } from './customer-portal.service';
import {
  cleanTaxId,
  CustomerPortalRepository,
  type CustomerPortalLink,
  type PortalCustomerData,
} from './domain/customer-portal';
import { renderCustomerPage } from './http/customer-portal-page';

class MemoryRepository extends CustomerPortalRepository {
  links: Array<CustomerPortalLink & { revoked: boolean }> = [];
  data: PortalCustomerData | null = {
    companyName: 'Loja <Ana>',
    customerName: 'Maria',
    documents: [
      {
        kind: 'nfse',
        id: 'n1',
        number: '12',
        issuedAt: new Date('2026-12-01T12:00:00Z'),
        amountCents: 15000,
        status: 'authorized',
      },
    ],
    receivables: [
      {
        documentId: 'n1',
        documentType: 'nfse',
        documentNumber: '12',
        amountCents: 15000,
        dueDate: '2026-12-30',
        pixBrCode: '00020126BR.GOV.BCB.PIX',
        pixPaymentLink: 'javascript:alert(1)',
        billetBarcode: null,
        billetLink: 'https://efi.example/boleto',
      },
    ],
  };
  async findActive(tenantId: string, companyId: string, taxId: string) {
    return (
      this.links.find(
        (l) =>
          !l.revoked &&
          l.tenantId === tenantId &&
          l.companyId === companyId &&
          l.taxId === taxId,
      ) ?? null
    );
  }
  async insert(link: CustomerPortalLink) {
    this.links.push({ ...link, revoked: false });
    return true;
  }
  async revokeActive(tenantId: string, companyId: string, taxId: string) {
    for (const l of this.links)
      if (
        l.tenantId === tenantId &&
        l.companyId === companyId &&
        l.taxId === taxId
      )
        l.revoked = true;
  }
  async findActiveByTokenHash(tokenHash: string) {
    return (
      this.links.find((l) => !l.revoked && l.tokenHash === tokenHash) ?? null
    );
  }
  customerData = jest.fn(async () => this.data);
}

function setup() {
  const repository = new MemoryRepository();
  const cipher = {
    encrypt: (v: string) => `enc:${v}`,
    decrypt: (v: string) => v.slice(4),
  };
  const config = { get: () => 'https://api.rgnotas.test/v1' };
  const companies = { findById: jest.fn(async () => ({ id: 'c1' })) };
  const downloads = {
    urlsFor: jest.fn(async (note: { invoiceId: string }) => ({
      page: `https://api.rgnotas.test/d/${note.invoiceId}`,
      pdf: `https://api.rgnotas.test/d/${note.invoiceId}/pdf`,
      xml: `https://api.rgnotas.test/d/${note.invoiceId}/xml`,
    })),
  };
  const service = new CustomerPortalService(
    repository,
    cipher as never,
    config as never,
    companies as never,
    downloads as never,
  );
  return { repository, service, companies, downloads };
}

const tokenOf = (url: string) => url.split('/c/')[1];

describe('CustomerPortalService', () => {
  it('cleans a CPF or CNPJ and refuses anything else', () => {
    expect(cleanTaxId('529.982.247-25')).toBe('52998224725');
    expect(cleanTaxId('12.abc.345/01de-35')).toBe('12ABC34501DE35');
    expect(cleanTaxId('123')).toBeNull();
    expect(cleanTaxId('1234567890123')).toBeNull();
  });

  it('gives the same link again and a new one on renew, which closes the old', async () => {
    const { service, companies } = setup();
    const first = await service.linkFor('t1', 'live', 'c1', '52998224725');
    expect(first.url).toMatch(
      /^https:\/\/api\.rgnotas\.test\/c\/[A-Za-z0-9_-]{43}$/,
    );
    expect(await service.linkFor('t1', 'live', 'c1', '52998224725')).toEqual(
      first,
    );
    const renewed = await service.linkFor(
      't1',
      'live',
      'c1',
      '52998224725',
      true,
    );
    expect(renewed.url).not.toBe(first.url);
    expect(await service.page(tokenOf(first.url))).toBeNull();
    expect(await service.page(tokenOf(renewed.url))).not.toBeNull();
    expect(companies.findById).toHaveBeenCalledWith('c1', 't1', 'live');
  });

  it('shows the notes with their download links and refuses a malformed token', async () => {
    const { service, repository } = setup();
    const { url } = await service.linkFor('t1', 'test', 'c1', '52998224725');
    const page = await service.page(
      tokenOf(url),
      new Date('2026-12-20T12:00:00Z'),
    );
    expect(page?.documents[0]).toMatchObject({
      id: 'n1',
      pdf: 'https://api.rgnotas.test/d/n1/pdf',
    });
    expect(page?.environment).toBe('test');
    expect(repository.customerData).toHaveBeenCalledWith(
      expect.objectContaining({ taxId: '52998224725' }),
      new Date('2024-12-20T12:00:00Z'),
      60,
    );
    expect(await service.page('not-a-token')).toBeNull();
  });

  it('renders plain HTML that escapes text and drops links that are not https', async () => {
    const { service } = setup();
    const { url } = await service.linkFor('t1', 'live', 'c1', '52998224725');
    const html = renderCustomerPage((await service.page(tokenOf(url)))!);
    expect(html).toContain('Loja &lt;Ana&gt;');
    expect(html).not.toContain('<Ana>');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('https://efi.example/boleto');
    expect(html).toContain('00020126BR.GOV.BCB.PIX');
    expect(html).not.toContain('<script');
  });
});
