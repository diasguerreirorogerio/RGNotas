import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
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
import { QuotesService } from '../application/quotes.service';
import type { QuoteFields, QuoteScope } from '../domain/quote';
import {
  LinkQuoteInvoiceDto,
  ListQuotesQueryDto,
  SaveQuoteDto,
  SetQuoteStatusDto,
  cleanQuoteTaxId,
} from './quotes.dto';

const blank = (value?: string): string | null => value?.trim() || null;

/** The body as the service saves it: trimmed, the CPF/CNPJ checked, the UF in capitals. */
export function toQuoteFields(dto: SaveQuoteDto): QuoteFields {
  const taxId = cleanQuoteTaxId(dto.customer.taxId);
  if (taxId === undefined)
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      code: 'validation_error',
      message: 'Request validation failed',
      details: [
        {
          field: 'customer.taxId',
          code: 'invalid',
          message: 'customer.taxId must be a valid CPF or CNPJ',
        },
      ],
    });
  return {
    companyId: dto.companyId,
    customer: {
      name: dto.customer.name.trim(),
      taxId,
      email: blank(dto.customer.email)?.toLowerCase() ?? null,
      city: blank(dto.customer.city),
      state: blank(dto.customer.state)?.toUpperCase() ?? null,
    },
    service: {
      description: dto.service.description.trim(),
      code: dto.service.code,
      municipalityCode: dto.service.municipalityCode ?? null,
    },
    amountCents: dto.amountCents,
    notes: blank(dto.notes),
    validUntil: dto.validUntil ?? null,
  };
}

/** Dashboard → Orçamentos. */
@Controller('quotes')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class QuotesController {
  constructor(private readonly quotes: QuotesService) {}

  private scope(req: RequestWithAuthContext): QuoteScope {
    const auth = req.authContext!;
    return {
      tenantId: auth.activeTenantId,
      environment: executionEnvironment(auth),
    };
  }

  @Get()
  @RequirePermission('nfse.invoices.view')
  async list(
    @Query() query: ListQuotesQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.quotes.list(this.scope(req), query));
  }

  @Post()
  @RequirePermission('nfse.invoices.issue')
  async create(@Body() dto: SaveQuoteDto, @Req() req: RequestWithAuthContext) {
    return data(await this.quotes.create(this.scope(req), toQuoteFields(dto)));
  }

  @Get(':id')
  @RequirePermission('nfse.invoices.view')
  async get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.quotes.get(this.scope(req), id));
  }

  @Put(':id')
  @RequirePermission('nfse.invoices.issue')
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SaveQuoteDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.quotes.update(this.scope(req), id, toQuoteFields(dto)),
    );
  }

  @Post(':id/status')
  @HttpCode(200)
  @RequirePermission('nfse.invoices.issue')
  async setStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SetQuoteStatusDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(await this.quotes.setStatus(this.scope(req), id, dto.status));
  }

  /** The NFS-e issued from the quote: called by the new-invoice page once the note is created. */
  @Post(':id/invoice')
  @HttpCode(200)
  @RequirePermission('nfse.invoices.issue')
  async linkInvoice(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: LinkQuoteInvoiceDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.quotes.linkInvoice(this.scope(req), id, dto.invoiceId),
    );
  }

  @Delete(':id')
  @HttpCode(200)
  @RequirePermission('nfse.invoices.issue')
  async remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
  ) {
    await this.quotes.remove(this.scope(req), id);
    return data(null);
  }
}
