import {
  BadRequestException,
  Body,
  Controller,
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
import { toProductOrderCustomer } from '@/modules/product-orders/http/product-orders.controller';
import { cleanQuoteTaxId } from '@/modules/quotes/http/quotes.dto';
import { data } from '@/shared/http/response';
import {
  FieldSalesService,
  type SalesActor,
  type SalesOrderInput,
} from '../application/field-sales.service';
import type { FieldSalesScope } from '../domain/field-sales';
import {
  ListSalesOrdersQueryDto,
  RouteDto,
  SalesCustomerDto,
  SalesOrderDto,
  SalespersonQueryDto,
  VisitDto,
} from './field-sales.dto';

const blank = (value?: string): string | null => value?.trim() || null;

/** A valid CPF or CNPJ, digits only; 400 otherwise. */
export function requiredTaxId(value: string): string {
  const taxId = cleanQuoteTaxId(value);
  if (!taxId)
    throw new BadRequestException({
      code: 'validation_error',
      message: 'Request validation failed',
      details: [
        {
          field: 'taxId',
          code: 'invalid',
          message: 'taxId must be a valid CPF or CNPJ',
        },
      ],
    });
  return taxId;
}

export function fieldSalesScope(
  req: RequestWithAuthContext,
  companyId: string,
): FieldSalesScope {
  const auth = req.authContext!;
  return {
    tenantId: auth.activeTenantId,
    environment: executionEnvironment(auth),
    companyId,
  };
}

function orderInput(dto: SalesOrderDto): SalesOrderInput {
  return {
    externalRef: dto.externalRef,
    customer: toProductOrderCustomer(dto.customer),
    items: dto.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discount: item.discount ?? 0,
    })),
    paymentTerms: blank(dto.paymentTerms),
    notes: blank(dto.notes),
    deliveryDate: dto.deliveryDate ?? null,
    takenAt: dto.takenAt ? new Date(dto.takenAt) : null,
  };
}

/** The sales app (RG Vendas). Each salesperson reaches only their own customers and orders. */
@Controller('field-sales/companies')
@UseGuards(ExecutionEnvironmentGuard)
@RequirePermission('field_sales.use')
@ApiExcludeController()
export class FieldSalesController {
  constructor(private readonly sales: FieldSalesService) {}

  private actor(
    req: RequestWithAuthContext,
    companyId: string,
    query: SalespersonQueryDto,
  ): Promise<SalesActor> {
    return this.sales.actor(
      req.authContext!,
      fieldSalesScope(req, companyId),
      query.salespersonId,
    );
  }

  @Get()
  async companies(
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(
      await this.sales.companies(req.authContext!, fieldSalesScope(req, '')),
    );
  }

  @Get(':companyId/snapshot')
  async snapshot(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: SalespersonQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(
      await this.sales.snapshot(await this.actor(req, companyId, query)),
    );
  }

  @Get(':companyId/orders')
  async orders(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: ListSalesOrdersQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(
      await this.sales.listOrders(await this.actor(req, companyId, query), {
        limit: query.limit,
        offset: query.offset,
      }),
    );
  }

  @Post(':companyId/orders')
  async createOrder(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: SalespersonQueryDto,
    @Body() body: SalesOrderDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.sales.createOrder(
        await this.actor(req, companyId, query),
        orderInput(body),
      ),
    );
  }

  @Put(':companyId/orders/:id')
  async updateOrder(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: SalespersonQueryDto,
    @Body() body: SalesOrderDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.sales.updateOrder(
        await this.actor(req, companyId, query),
        id,
        orderInput(body),
      ),
    );
  }

  @Put(':companyId/customers')
  @HttpCode(204)
  async saveCustomer(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: SalespersonQueryDto,
    @Body() body: SalesCustomerDto,
    @Req() req: RequestWithAuthContext,
  ) {
    await this.sales.saveCustomer(await this.actor(req, companyId, query), {
      taxId: requiredTaxId(body.taxId),
      name: body.name.trim(),
      email: blank(body.email)?.toLowerCase() ?? null,
      phone: body.phone ?? null,
      address: body.address
        ? { ...body.address, complement: blank(body.address.complement) }
        : null,
    });
  }

  @Put(':companyId/customers/:taxId/route')
  @HttpCode(204)
  async setRoute(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('taxId') taxId: string,
    @Query() query: SalespersonQueryDto,
    @Body() body: RouteDto,
    @Req() req: RequestWithAuthContext,
  ) {
    await this.sales.setRoute(
      await this.actor(req, companyId, query),
      requiredTaxId(taxId),
      { weekdays: body.weekdays, position: body.position },
    );
  }

  @Post(':companyId/visits')
  @HttpCode(204)
  async saveVisit(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: SalespersonQueryDto,
    @Body() body: VisitDto,
    @Req() req: RequestWithAuthContext,
  ) {
    await this.sales.saveVisit(await this.actor(req, companyId, query), {
      id: body.id,
      customerTaxId: body.customerTaxId
        ? requiredTaxId(body.customerTaxId)
        : null,
      customerName: body.customerName.trim(),
      outcome: body.outcome,
      note: blank(body.note),
      visitedAt: new Date(body.visitedAt),
    });
  }

  @Get(':companyId/products/:productId/photo')
  async photo(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const actor = await this.actor(req, companyId, {});
    const photo = await this.sales.photo(actor.scope, productId);
    res.setHeader('Cache-Control', 'private, max-age=60');
    return data({
      mime: photo.mime,
      version: photo.version,
      content: photo.content.toString('base64'),
    });
  }
}
