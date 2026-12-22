import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { data } from '@/shared/http/response';
import { StoreCreditService } from '../application/store-credit.service';
import type { StoreCreditScope } from '../domain/store-credit';
import { SetStoreCreditTermsDto } from './store-credit.dto';

/** The CPF or CNPJ of the path, digits and letters only. */
function taxIdOf(value: string): string {
  const taxId = value.replace(/[.\s/-]/g, '').toUpperCase();
  if (!/^(\d{11}|[0-9A-Z]{14})$/.test(taxId))
    throw new BadRequestException({
      code: 'TAX_ID_INVALID',
      message: 'taxId must be a CPF or a CNPJ',
    });
  return taxId;
}

/** Dashboard → Clientes → Fiado and the quick sale's store credit. Kept out of the public API. */
@Controller('store-credit')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class StoreCreditController {
  constructor(private readonly credit: StoreCreditService) {}

  private scope(req: RequestWithAuthContext): StoreCreditScope {
    const auth = req.authContext!;
    return {
      tenantId: auth.activeTenantId,
      environment: executionEnvironment(auth),
    };
  }

  @Get('customers')
  @RequirePermission('nfe.documents.view')
  async accounts(
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.credit.accounts(this.scope(req)));
  }

  @Get('customers/:taxId')
  @RequirePermission('nfe.documents.view')
  async account(
    @Param('taxId') taxId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.credit.account(this.scope(req), taxIdOf(taxId)));
  }

  @Put('customers/:taxId')
  @RequirePermission('nfe.documents.issue')
  async setTerms(
    @Param('taxId') taxId: string,
    @Body() dto: SetStoreCreditTermsDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.credit.setTerms(
        this.scope(req),
        taxIdOf(taxId),
        dto.limitCents,
        dto.days ?? null,
      ),
    );
  }
}
