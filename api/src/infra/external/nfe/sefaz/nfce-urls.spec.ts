import type { Uf } from '@/modules/fiscal-core/domain/ports/authority.port';
import { AuthorityNotConfiguredError, ENDPOINTS_65 } from './endpoints';
import { NFCE_URLS, nfceUrlsFor } from './nfce-urls';
import { UF_TABLE } from './uf';

const ufsOf65 = (): Array<{ uf: Uf; tpAmb: 1 | 2 }> => {
  const found: Array<{ uf: Uf; tpAmb: 1 | 2 }> = [];
  for (const row of ENDPOINTS_65)
    for (const [uf, info] of Object.entries(UF_TABLE) as Array<
      [Uf, (typeof UF_TABLE)[Uf]]
    >)
      if (
        info.authorizer65 === row.authority &&
        !found.some((f) => f.uf === uf && f.tpAmb === row.tpAmb)
      )
        found.push({ uf, tpAmb: row.tpAmb });
  return found;
};

describe('NFC-e URLs per UF', () => {
  it('SP has its two URLs in both environments', () => {
    expect(nfceUrlsFor('SP', 2).qrCode).toBe(
      'https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode',
    );
    expect(nfceUrlsFor('SP', 1).qrCode).toBe(
      'https://www.nfce.fazenda.sp.gov.br/qrcode',
    );
  });

  // The web services of an authority come in before the QR Code addresses of all its UFs (SVRS serves
  // 19 UFs, few with a confirmed https QR Code): so the rule runs from the URLs to the web services.
  it('every UF with the two URLs has the web services of its NFC-e authority', () => {
    const withServices = ufsOf65();
    for (const [uf, byEnv] of Object.entries(NFCE_URLS) as Array<
      [Uf, Partial<Record<1 | 2, unknown>>]
    >)
      for (const tpAmb of Object.keys(byEnv).map(Number) as Array<1 | 2>)
        expect(withServices).toContainEqual({ uf, tpAmb });
  });

  it.each(['AM', 'AP', 'MG', 'PA', 'RS', 'SC'] as const)(
    '%s has its homologação URLs and no production line yet (QR Code v2 with CSC)',
    (uf) => {
      expect(new URL(nfceUrlsFor(uf, 2).qrCode).protocol).toBe('https:');
      expect(() => nfceUrlsFor(uf, 1)).toThrow(AuthorityNotConfiguredError);
    },
  );

  it('leaves out the UFs whose published QR Code address is http', () => {
    for (const uf of ['BA', 'PE', 'RJ', 'PR', 'MS', 'MT', 'RR'] as const)
      expect(() => nfceUrlsFor(uf, 2)).toThrow(AuthorityNotConfiguredError);
  });

  it('urlChave fits the XSD (21 to 85); hosts are .gov.br; the QR Code is https', () => {
    for (const byEnv of Object.values(NFCE_URLS))
      for (const urls of Object.values(byEnv)) {
        expect(urls.urlChave.length).toBeGreaterThanOrEqual(21);
        expect(urls.urlChave.length).toBeLessThanOrEqual(85);
        const qr = new URL(urls.qrCode);
        expect(qr.protocol).toBe('https:');
        // urlChave is written as the UF publishes it: some UFs (GO) list it without a scheme.
        const chave = new URL(
          /^https?:\/\//.test(urls.urlChave)
            ? urls.urlChave
            : `https://${urls.urlChave}`,
        );
        expect(chave.protocol).not.toBe('http:');
        for (const url of [qr, chave]) {
          expect(url.hostname.endsWith('.gov.br')).toBe(true);
          expect(url.search).toBe('');
        }
      }
  });

  it('GO authorizes its own NFC-e and has the IT 2025.003 QR Code hosts', () => {
    expect(UF_TABLE.GO.authorizer65).toBe('GO');
    expect(nfceUrlsFor('GO', 2)).toEqual({
      qrCode:
        'https://nfewebhomolog.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe',
      urlChave: 'www.nfce.go.gov.br/post/ver/214413/consulta-nfc-e-homologacao',
    });
    expect(nfceUrlsFor('GO', 1)).toEqual({
      qrCode: 'https://nfeweb.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe',
      urlChave: 'www.sefaz.go.gov.br/nfce/consulta',
    });
  });

  it('a UF without a line fails', () => {
    expect(() => nfceUrlsFor('AC', 2)).toThrow(AuthorityNotConfiguredError);
  });
});
