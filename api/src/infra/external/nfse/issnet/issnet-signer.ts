import { SignedXml } from 'xml-crypto';
import {
  firstCertificateBase64,
  openingTag,
  XmlAlreadySignedError,
  XmlSigningError,
} from '@/infra/external/nfe/sefaz/xml-signer';

/**
 * Algorithms of the Nota Control integration manual (NFS-e Padrão Nacional v1.01, item 7.3.3):
 * inclusive C14N 1.0, enveloped signature, RSA-SHA1 and SHA-1. The Sefin Nacional signs with
 * SHA-256; the city's web service asks for SHA-1, so the DPS is signed here and not by open-nfse.
 */
const ALGORITHMS = {
  canonicalization: 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315',
  signature: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
  digest: 'http://www.w3.org/2000/09/xmldsig#sha1',
  enveloped: 'http://www.w3.org/2000/09/xmldsig#enveloped-signature',
} as const;

/** `infDPS` is signed inside `DPS`, `infPedReg` inside `pedRegEvento`. */
export type IssnetReferenceTag = 'infDPS' | 'infPedReg';

export interface IssnetSigningKey {
  readonly certPem: string;
  readonly keyPem: string;
}

/**
 * Enveloped XMLDSig with `<Signature>` as the last child of the parent of the signed element.
 * The manual asks for no X509SubjectName, X509IssuerSerial or KeyValue: only the certificate goes.
 */
export function signIssnetXml(
  xml: string,
  referenceTag: IssnetReferenceTag,
  key: IssnetSigningKey,
): string {
  if (/<(?:[\w-]+:)?Signature[\s>]/.test(xml))
    throw new XmlAlreadySignedError();
  const element = openingTag(xml, referenceTag);
  const id = element ? /\bId="([^"]+)"/.exec(element)?.[1] : undefined;
  if (!id)
    throw new XmlSigningError(`<${referenceTag}> without an Id attribute`);
  const certBase64 = firstCertificateBase64(key.certPem);
  const signer = new SignedXml({
    privateKey: key.keyPem,
    canonicalizationAlgorithm: ALGORITHMS.canonicalization,
    signatureAlgorithm: ALGORITHMS.signature,
    getKeyInfoContent: () =>
      `<X509Data><X509Certificate>${certBase64}</X509Certificate></X509Data>`,
  });
  signer.addReference({
    xpath: `//*[@Id='${id}']`,
    transforms: [ALGORITHMS.enveloped, ALGORITHMS.canonicalization],
    digestAlgorithm: ALGORITHMS.digest,
    uri: `#${id}`,
  });
  try {
    signer.computeSignature(xml, {
      location: { reference: `//*[@Id='${id}']/..`, action: 'append' },
    });
  } catch {
    // The library message can quote the document (personal data), so it is not propagated.
    throw new XmlSigningError('the signature could not be computed');
  }
  return signer.getSignedXml();
}
