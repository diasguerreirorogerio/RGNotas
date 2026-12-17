/** The company's certificate could not be loaded (missing, expired, wrong password): `reason` says why. */
export class RecipientCertificateError extends Error {
  constructor(readonly reason: unknown) {
    super('The recipient certificate is not usable');
    this.name = 'RecipientCertificateError';
  }
}
