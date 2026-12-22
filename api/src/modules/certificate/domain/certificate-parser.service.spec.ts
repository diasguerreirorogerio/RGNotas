/* eslint-disable @typescript-eslint/no-unsafe-call,@typescript-eslint/no-unsafe-member-access,@typescript-eslint/no-unsafe-return,@typescript-eslint/no-unsafe-argument */
import * as forge from 'node-forge';
import { CertificateParserService } from './certificate-parser.service';

const COMPANY = '11222333000181';
const REGISTRATION_AUTHORITY = '29979036000140';
const PASSWORD = 'secret';

const OID_CNPJ = '2.16.76.1.3.3';
const OID_RESPONSIBLE_NAME = '2.16.76.1.3.2';
const OID_LEGAL_NAME = '2.16.76.1.3.8';

/** subjectAltName with ICP-Brasil otherName entries: [oid, value] pairs. */
function icpBrasilAltNames(entries: [string, string, number?][]): string {
  const otherName = ([oid, value, type]: [string, string, number?]) =>
    forge.asn1.create(forge.asn1.Class.CONTEXT_SPECIFIC, 0, true, [
      forge.asn1.create(
        forge.asn1.Class.UNIVERSAL,
        forge.asn1.Type.OID,
        false,
        forge.asn1.oidToDer(oid).getBytes(),
      ),
      forge.asn1.create(forge.asn1.Class.CONTEXT_SPECIFIC, 0, true, [
        forge.asn1.create(
          forge.asn1.Class.UNIVERSAL,
          type ?? forge.asn1.Type.PRINTABLESTRING,
          false,
          type === forge.asn1.Type.UTF8 ? forge.util.encodeUtf8(value) : value,
        ),
      ]),
    ]);
  return forge.asn1
    .toDer(
      forge.asn1.create(
        forge.asn1.Class.UNIVERSAL,
        forge.asn1.Type.SEQUENCE,
        true,
        entries.map(otherName),
      ),
    )
    .getBytes();
}

function buildP12(options: {
  subject: forge.pki.CertificateField[];
  altNames?: [string, string, number?][];
}): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 86_400_000);
  cert.setSubject(options.subject);
  cert.setIssuer([{ name: 'commonName', value: 'AC Teste' }]);
  if (options.altNames) {
    cert.setExtensions([
      {
        id: '2.5.29.17',
        critical: false,
        value: icpBrasilAltNames(options.altNames),
      } as never,
    ]);
  }
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], PASSWORD, {
    algorithm: '3des',
  });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
}

// ICP-Brasil encodes the subject as C, O, OU..., CN: the CN comes last.
const subjectOf = (cn: string): forge.pki.CertificateField[] => [
  { name: 'countryName', value: 'BR' },
  { name: 'organizationName', value: 'ICP-Brasil' },
  { shortName: 'OU', value: 'Secretaria da Receita Federal do Brasil - RFB' },
  { shortName: 'OU', value: REGISTRATION_AUTHORITY },
  { shortName: 'OU', value: 'AC Exemplo v5' },
  { name: 'commonName', value: cn },
];

const parse = (p12: Buffer) =>
  new CertificateParserService().parseP12(p12, PASSWORD);

describe('CertificateParserService tax id', () => {
  it('reads the CNPJ from the ICP-Brasil subjectAltName, not from another number in the subject', () => {
    const p12 = buildP12({
      subject: subjectOf('EMPRESA TESTE LTDA:' + COMPANY),
      altNames: [[OID_CNPJ, COMPANY]],
    });
    expect(parse(p12).taxId).toBe(COMPANY);
  });

  it('is not fooled by the registration authority CNPJ that appears before the CN', () => {
    const p12 = buildP12({
      subject: subjectOf('EMPRESA TESTE LTDA:' + COMPANY),
    });
    const parsed = parse(p12);
    expect(parsed.taxId).toBe(COMPANY);
    expect(
      new CertificateParserService().extractCNPJFromSubject(parsed.subject),
    ).toBe(COMPANY);
  });

  it('prefers the subjectAltName when the CN holds something else', () => {
    const p12 = buildP12({
      subject: subjectOf('EMPRESA TESTE LTDA'),
      altNames: [
        [OID_RESPONSIBLE_NAME, 'JOAO DA SILVA'],
        [OID_CNPJ, COMPANY],
      ],
    });
    expect(parse(p12).taxId).toBe(COMPANY);
  });

  it('returns null for a person certificate (e-CPF), so no company is rejected for it', () => {
    const p12 = buildP12({ subject: subjectOf('JOAO DA SILVA:12345678909') });
    expect(parse(p12).taxId).toBeNull();
  });

  it('reads a formatted CNPJ in the CN', () => {
    const p12 = buildP12({ subject: subjectOf('EMPRESA 11.222.333/0001-81') });
    expect(parse(p12).taxId).toBe(COMPANY);
  });
  describe('alphanumeric CNPJ (2026 format)', () => {
    const ALPHANUMERIC = 'RLJ1XFI8000102';

    it('is not replaced by the numeric CNPJ of the registration authority', () => {
      // The old rule only looked for 14 digits and picked the OU number instead.
      const p12 = buildP12({
        subject: subjectOf('EMPRESA TESTE LTDA:' + ALPHANUMERIC),
      });
      const parsed = parse(p12);
      expect(parsed.taxId).toBe(ALPHANUMERIC);
      expect(
        new CertificateParserService().extractCNPJFromSubject(parsed.subject),
      ).toBe(ALPHANUMERIC);
    });

    it('reads it from the ICP-Brasil subjectAltName', () => {
      const p12 = buildP12({
        subject: subjectOf('EMPRESA TESTE LTDA'),
        altNames: [[OID_CNPJ, ALPHANUMERIC]],
      });
      expect(parse(p12).taxId).toBe(ALPHANUMERIC);
    });

    it('reads the formatted form RL.J1X.FI8/0001-02', () => {
      const p12 = buildP12({
        subject: subjectOf('EMPRESA TESTE LTDA RL.J1X.FI8/0001-02'),
      });
      expect(parse(p12).taxId).toBe(ALPHANUMERIC);
    });

    it('does not take a common word with digits for a CNPJ', () => {
      const p12 = buildP12({ subject: subjectOf('MARIA DA SILVA 2026') });
      expect(parse(p12).taxId).toBeNull();
    });
  });
});

describe('CertificateParserService legal name', () => {
  it('takes the CN without the CNPJ after the colon', () => {
    const p12 = buildP12({
      subject: subjectOf('SUPERMERCADO BOM PRECO LTDA:' + COMPANY),
      altNames: [[OID_CNPJ, COMPANY]],
    });
    expect(parse(p12).legalName).toBe('SUPERMERCADO BOM PRECO LTDA');
  });

  it('removes a punctuated CNPJ from the CN', () => {
    const p12 = buildP12({
      subject: subjectOf('EMPRESA TESTE LTDA 11.222.333/0001-81'),
    });
    expect(parse(p12).legalName).toBe('EMPRESA TESTE LTDA');
  });

  it('keeps the whole CN when the CNPJ is only in the subjectAltName', () => {
    const p12 = buildP12({
      subject: subjectOf('EMPRESA TESTE LTDA'),
      altNames: [
        [OID_RESPONSIBLE_NAME, 'JOAO DA SILVA'],
        [OID_CNPJ, COMPANY],
      ],
    });
    expect(parse(p12).legalName).toBe('EMPRESA TESTE LTDA');
  });

  it('prefers the ICP-Brasil legal name field, accents included', () => {
    const p12 = buildP12({
      subject: subjectOf('EMPRESA:' + COMPANY),
      altNames: [
        [OID_CNPJ, COMPANY],
        [OID_LEGAL_NAME, 'Padaria São João Ltda', forge.asn1.Type.UTF8],
      ],
    });
    expect(parse(p12).legalName).toBe('Padaria São João Ltda');
  });

  it('never keeps the responsible person name or the registration authority number', () => {
    const p12 = buildP12({
      subject: subjectOf('EMPRESA TESTE LTDA:' + COMPANY),
      altNames: [
        [OID_RESPONSIBLE_NAME, 'JOAO DA SILVA'],
        [OID_CNPJ, COMPANY],
      ],
    });
    const name = parse(p12).legalName ?? '';
    expect(name).not.toContain('JOAO');
    expect(name).not.toContain(REGISTRATION_AUTHORITY);
  });

  it('is null when the CN holds only the CNPJ', () => {
    const p12 = buildP12({ subject: subjectOf(COMPANY) });
    expect(parse(p12).legalName).toBeNull();
  });

  it('removes an alphanumeric CNPJ (2026 format)', () => {
    const p12 = buildP12({
      subject: subjectOf('EMPRESA NOVA LTDA:RLJ1XFI8000102'),
    });
    expect(parse(p12).legalName).toBe('EMPRESA NOVA LTDA');
  });
});
