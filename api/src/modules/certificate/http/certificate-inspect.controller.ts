import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiKeyEndpoint } from '@/modules/auth/api-key-endpoint.decorator';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { CertificateService } from '../application/certificate.service';
import { UploadCertificateDto } from './certificate.dto';

interface UploadedFileDto {
  buffer: Buffer;
  size: number;
}

/**
 * Reads the CNPJ, legal name and validity of an A1 certificate to fill the company form before the
 * company exists. Nothing is stored: the file and the password are used once and dropped.
 */
@ApiTags('certificates')
@Controller('certificates')
export class CertificateInspectController {
  constructor(private readonly certService: CertificateService) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('inspect')
  @HttpCode(HttpStatus.OK)
  @ApiKeyEndpoint()
  @RequirePermission('nfse.companies.manage')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 } }))
  @ApiOperation({
    summary:
      'Read the CNPJ, legal name and validity of a PKCS#12 certificate without saving it',
  })
  inspect(
    @UploadedFile() file: UploadedFileDto | undefined,
    @Body() body: UploadCertificateDto,
  ) {
    if (!file) {
      throw new BadRequestException({
        code: 'CERTIFICATE_FILE_REQUIRED',
        message: 'Certificate file is required',
      });
    }
    if (!body.password) {
      throw new BadRequestException({
        code: 'CERTIFICATE_PASSWORD_REQUIRED',
        message: 'Certificate password is required',
      });
    }
    const identity = this.certService.inspect(file.buffer, body.password);
    return {
      taxId: identity.taxId,
      legalName: identity.legalName,
      validFrom: identity.validFrom.toISOString(),
      validUntil: identity.validUntil.toISOString(),
      expired: identity.expired,
    };
  }
}
