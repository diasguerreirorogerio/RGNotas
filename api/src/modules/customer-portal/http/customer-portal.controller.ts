import {
  BadRequestException,
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiExcludeController,
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { isValidCnpj } from '@/shared/fiscal/cnpj';
import { isValidCpf } from '@/shared/fiscal/cpf';
import { data } from '@/shared/http/response';
import { CustomerPortalService } from '../customer-portal.service';
import { cleanTaxId } from '../domain/customer-portal';

export class CustomerPortalLinkDto {
  @ApiProperty({
    example: '52998224725',
    description: 'CPF or CNPJ of the customer.',
  })
  @IsString()
  @MaxLength(18)
  taxId!: string;

  @ApiPropertyOptional({
    default: false,
    description: 'Make a new link: the old one stops working.',
  })
  @IsOptional()
  @IsBoolean()
  renew?: boolean;
}

/** The link of a customer's page (panel only, not part of the public API). */
@ApiExcludeController()
@UseGuards(ExecutionEnvironmentGuard)
@Controller('companies/:id/customer-portal-link')
export class CustomerPortalController {
  constructor(private readonly portal: CustomerPortalService) {}

  @Post()
  @RequirePermission(['nfse.invoices.issue', 'nfe.documents.issue'])
  async link(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CustomerPortalLinkDto,
    @Req() req: RequestWithAuthContext,
  ) {
    const taxId = cleanTaxId(dto.taxId);
    if (
      !taxId ||
      !(
        (taxId.length === 11 && isValidCpf(taxId)) ||
        (taxId.length === 14 && isValidCnpj(taxId))
      )
    )
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'validation_error',
        message: 'Request validation failed',
        details: [
          {
            field: 'taxId',
            code: 'invalid',
            message: 'The CPF or CNPJ of the customer is not valid',
          },
        ],
      });
    const auth = req.authContext!;
    return data(
      await this.portal.linkFor(
        auth.activeTenantId,
        executionEnvironment(auth),
        id,
        taxId,
        dto.renew === true,
      ),
    );
  }
}
