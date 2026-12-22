import { SignedXml } from 'xml-crypto';
import { makeTestA1 } from '../../../../../test/fixtures/nfe/test-a1';
import { loadCertificate } from '@/infra/external/nfe/sefaz/certificate-loader';
import { XmlAlreadySignedError } from '@/infra/external/nfe/sefaz/xml-signer';
import { signIssnetXml } from './issnet-signer';

const NS = 'http://www.sped.fazenda.gov.br/nfse';
const DPS = `<DPS xmlns="${NS}" versao="1.01"><infDPS Id="DPS520870721122233300018100001000000000000007"><tpAmb>2</tpAmb><serie>1</serie><nDPS>7</nDPS></infDPS></DPS>`;
const EVENT = `<pedRegEvento xmlns="${NS}" versao="1.01"><infPedReg Id="PRE52087071211222333000181000000000000000000000000000101101"><tpAmb>2</tpAmb></infPedReg></pedRegEvento>`;

function certificate() {
  const { pfx, password } = makeTestA1({ cnpj: '11222333000181' });
  return loadCertificate(pfx, password);
}

function verify(signedXml: string, certPem: string): boolean {
  const signature = /<Signature[\s\S]*<\/Signature>/.exec(signedXml)?.[0];
  if (!signature) return false;
  const checker = new SignedXml({ publicCert: certPem });
  checker.loadSignature(signature);
  return checker.checkSignature(signedXml);
}

describe('signIssnetXml', () => {
  const cert = certificate();

  it.each([
    ['infDPS', DPS, '</DPS>'],
    ['infPedReg', EVENT, '</pedRegEvento>'],
  ] as const)(
    'signs %s with RSA-SHA1 as the last child of its parent',
    (tag, xml, closing) => {
      const signed = signIssnetXml(xml, tag, cert);
      expect(verify(signed, cert.certPem)).toBe(true);
      expect(signed).toContain(
        'Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"',
      );
      expect(signed).toContain(
        'Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"',
      );
      expect(signed.endsWith(`</Signature>${closing}`)).toBe(true);
      expect(signed).toContain('<X509Certificate>');
      expect(signed).not.toContain('X509SubjectName');
    },
  );

  it('fails verification when the DPS changes after signing', () => {
    const signed = signIssnetXml(DPS, 'infDPS', cert);
    expect(
      verify(signed.replace('<nDPS>7</nDPS>', '<nDPS>8</nDPS>'), cert.certPem),
    ).toBe(false);
  });

  it('refuses a document that is already signed', () => {
    const signed = signIssnetXml(DPS, 'infDPS', cert);
    expect(() => signIssnetXml(signed, 'infDPS', cert)).toThrow(
      XmlAlreadySignedError,
    );
  });

  it('refuses an element without Id', () => {
    expect(() =>
      signIssnetXml(`<DPS xmlns="${NS}"><infDPS/></DPS>`, 'infDPS', cert),
    ).toThrow(/without an Id/);
  });
});
