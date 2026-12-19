import { BadRequestException } from '@nestjs/common';
import { CertificateInspectController } from './certificate-inspect.controller';
import type { CertificateService } from '../application/certificate.service';

const PASSWORD = 'S3nh@-Secreta-123';

function make() {
  const inspect = jest.fn().mockReturnValue({
    taxId: '11222333000181',
    legalName: 'EMPRESA TESTE LTDA',
    validFrom: new Date('2026-01-01T00:00:00Z'),
    validUntil: new Date('2027-01-01T00:00:00Z'),
    expired: false,
  });
  const controller = new CertificateInspectController({
    inspect,
  } as unknown as CertificateService);
  return { controller, inspect };
}

describe('CertificateInspectController', () => {
  const file = { buffer: Buffer.from('pfx'), size: 3 };

  it('answers the identity of the certificate and never the password', () => {
    const { controller, inspect } = make();
    const answer = controller.inspect(file, { password: PASSWORD });
    expect(answer).toEqual({
      taxId: '11222333000181',
      legalName: 'EMPRESA TESTE LTDA',
      validFrom: '2026-01-01T00:00:00.000Z',
      validUntil: '2027-01-01T00:00:00.000Z',
      expired: false,
    });
    expect(inspect).toHaveBeenCalledWith(file.buffer, PASSWORD);
    expect(JSON.stringify(answer)).not.toContain(PASSWORD);
  });

  it('asks for the file', () => {
    const { controller, inspect } = make();
    expect(() => controller.inspect(undefined, { password: PASSWORD })).toThrow(
      BadRequestException,
    );
    expect(inspect).not.toHaveBeenCalled();
  });

  it('asks for the password', () => {
    const { controller, inspect } = make();
    expect(() => controller.inspect(file, { password: '' })).toThrow(
      BadRequestException,
    );
    expect(inspect).not.toHaveBeenCalled();
  });
});
