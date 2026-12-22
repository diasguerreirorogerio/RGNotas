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
import { cleanQuoteTaxId } from '@/modules/quotes/http/quotes.dto';
import { ProductOrdersService } from '../application/product-orders.service';
import type {
  ProductOrderCustomer,
  ProductOrderFields,
  ProductOrderScope,
} from '../domain/product-order';
import {
  LinkProductOrderNoteDto,
  ListProductOrdersQueryDto,
  SaveProductOrderDto,
  SetProductOrderStatusDto,
} from './product-orders.dto';

const blank = (value?: string): string | null => value?.trim() || null;

/** The customer as it is saved: trimmed, the CPF/CNPJ checked, the UF in capitals. */
export function toProductOrderCustomer(
  c: SaveProductOrderDto['customer'],
): ProductOrderCustomer {
  const taxId = cleanQuoteTaxId(c.taxId);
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
    name: c.name.trim(),
    taxId,
    email: blank(c.email)?.toLowerCase() ?? null,
    phone: blank(c.phone),
    street: blank(c.street),
    number: blank(c.number),
    district: blank(c.district),
    zip: blank(c.zip)?.replace(/\D/g, '') ?? null,
    cityCode: blank(c.cityCode),
    city: blank(c.city),
    state: blank(c.state)?.toUpperCase() ?? null,
  };
}

/** The body as the service saves it. */
export function toProductOrderFields(
  dto: SaveProductOrderDto,
): ProductOrderFields {
  return {
    companyId: dto.companyId,
    customer: toProductOrderCustomer(dto.customer),
    items: dto.items.map((item) => ({
      productId: item.productId ?? null,
      code: item.code?.trim() ?? '',
      gtin: item.gtin ?? null,
      description: item.description.trim(),
      ncm: item.ncm,
      cfop: item.cfop,
      unit: item.unit.trim().toUpperCase(),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discount: item.discount ?? 0,
    })),
    notes: blank(dto.notes),
    deliveryDate: dto.deliveryDate ?? null,
  };
}

/** Dashboard → Pedidos: products a customer ordered, until they become an NF-e or a NFC-e. */
@Controller('product-orders')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class ProductOrdersController {
  constructor(private readonly orders: ProductOrdersService) {}

  private scope(req: RequestWithAuthContext): ProductOrderScope {
    const auth = req.authContext!;
    return {
      tenantId: auth.activeTenantId,
      environment: executionEnvironment(auth),
    };
  }

  @Get()
  @RequirePermission('nfe.documents.view')
  async list(
    @Query() query: ListProductOrdersQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.orders.list(this.scope(req), query));
  }

  @Post()
  @RequirePermission('nfe.documents.issue')
  async create(
    @Body() dto: SaveProductOrderDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.orders.create(this.scope(req), toProductOrderFields(dto)),
    );
  }

  @Get(':id')
  @RequirePermission('nfe.documents.view')
  async get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.orders.get(this.scope(req), id));
  }

  @Put(':id')
  @RequirePermission('nfe.documents.issue')
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SaveProductOrderDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.orders.update(this.scope(req), id, toProductOrderFields(dto)),
    );
  }

  @Post(':id/status')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async setStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SetProductOrderStatusDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(await this.orders.setStatus(this.scope(req), id, dto.status));
  }

  /** The NF-e or NFC-e issued from the order: called by the new-note page once the note is created. */
  @Post(':id/note')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async linkNote(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: LinkProductOrderNoteDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.orders.linkNote(this.scope(req), id, dto.documentId),
    );
  }

  @Delete(':id')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
  ) {
    await this.orders.remove(this.scope(req), id);
    return data(null);
  }
}
