export class CertificateNotFoundError extends Error {
  constructor(certId: string) {
    super(`Certificate not found: ${certId}`);
    this.name = 'CertificateNotFoundError';
  }
}

export class CertificateInvalidError extends Error {
  constructor(reason: string) {
    super(`Certificate is invalid: ${reason}`);
    this.name = 'CertificateInvalidError';
  }
}

export class CertificateExpiredError extends Error {
  public readonly validUntil: Date;

  constructor(validUntil: Date) {
    super(`Certificate expired on ${validUntil.toISOString()}`);
    this.name = 'CertificateExpiredError';
    this.validUntil = validUntil;
  }
}

export class CertificateTaxIdMismatchError extends Error {
  /** Public company data, safe to show so the user can see what was compared. */
  readonly safeDetails?: { certificateTaxId: string; companyTaxId: string };

  constructor(certificateTaxId?: string, companyTaxId?: string) {
    super('Certificate CNPJ does not match company tax ID');
    this.name = 'CertificateTaxIdMismatchError';
    if (certificateTaxId && companyTaxId) {
      this.safeDetails = { certificateTaxId, companyTaxId };
    }
  }
}

/** The certificate holds no CNPJ (an e-CPF, or an unknown layout), so it cannot fill a company. */
export class CertificateWithoutCnpjError extends Error {
  constructor() {
    super('Certificate does not carry a CNPJ');
    this.name = 'CertificateWithoutCnpjError';
  }
}
