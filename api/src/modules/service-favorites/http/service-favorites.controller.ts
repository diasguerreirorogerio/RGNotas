import {
  Body,
  BadRequestException,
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
  UnauthorizedException,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  Optional,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiExcludeEndpoint,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { MAX_IMPORT_BYTES } from '@/modules/import/domain/import';
import { ImportFileInvalidError } from '@/modules/import/domain/import-error';
import type { UploadedImportFile } from '@/modules/import/http/import.dto';
import { MapUploadLimitInterceptor } from '@/modules/import/http/map-upload-limit.interceptor';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { ApiKeyEndpoint } from '@/modules/auth/api-key-endpoint.decorator';
import type {
  AuthContext,
  RequestWithAuthContext,
} from '@/modules/auth/auth-context';
import { CompanyService } from '@/modules/company/application/company.service';
import { AccountAuditRecorder } from '@/modules/account-audit/domain/account-audit';
import { recordSafely } from '@/shared/audit/record-safely';
import { data } from '@/shared/http/response';
import type { DataEnvelope } from '@/shared/http/response';
import { ProductImportService } from '../application/product-import.service';
import type { ProductImportResult } from '../application/product-import.service';
import { MAX_MARKUP_PERCENT, MAX_PURCHASE_FILES } from '../domain/purchase-xml';
import { ServiceFavoritesService } from '../application/service-favorites.service';
import { defaultInventoryDate } from '../domain/inventory';
import type { Inventory } from '../domain/inventory';
import type {
  FavoriteKind,
  NewServiceFavorite,
  ServiceFavorite,
  StockMovement,
} from '../domain/service-favorite';
import {
  AdjustStockDto,
  InventoryQueryDto,
  CreateServiceFavoriteDto,
  SetProductPricingDto,
  PRODUCT_DESCRIPTION_MAX,
} from './service-favorites.dto';

function kindOf(value: string | undefined): FavoriteKind {
  if (value === undefined || value === 'service') return 'service';
  if (value === 'product') return 'product';
  throw new BadRequestException({
    code: 'ERROR_VALIDATION',
    message: 'kind must be service or product',
  });
}

function toNewFavorite(dto: CreateServiceFavoriteDto): NewServiceFavorite {
  if (dto.kind !== 'product')
    return {
      kind: 'service',
      label: dto.label as string,
      description: dto.description,
      serviceCode: dto.serviceCode,
      amountCents: dto.amountCents ?? null,
      municipalityCode: dto.municipalityCode ?? null,
    };
  if (dto.description.length > PRODUCT_DESCRIPTION_MAX)
    throw new BadRequestException({
      code: 'ERROR_VALIDATION',
      message: `description of a product has up to ${PRODUCT_DESCRIPTION_MAX} characters`,
    });
  return {
    kind: 'product',
    label: dto.description,
    description: dto.description,
    code: dto.code ?? '',
    gtin: dto.gtin ?? null,
    ncm: dto.ncm,
    cest: dto.cest ?? null,
    cfop: dto.cfop ?? null,
    unit: dto.unit ?? 'UN',
    unitPrice: dto.unitPrice,
    costPrice: dto.costPrice ?? null,
    csosn: dto.csosn ?? null,
    origin: dto.origin ?? null,
  };
}

@UseGuards(ExecutionEnvironmentGuard)
@ApiTags('service-favorites')
@Controller('companies/:companyId/service-favorites')
export class ServiceFavoritesController {
  constructor(
    private readonly favorites: ServiceFavoritesService,
    private readonly companies: CompanyService,
    private readonly productImport: ProductImportService,
    @Optional() private readonly audit?: AccountAuditRecorder,
  ) {}

  /** Account audit of catalog changes made in bulk or to the stock (never on a dry run). */
  private async record(
    req: RequestWithAuthContext,
    action:
      'product.imported' | 'product.stock_adjusted' | 'product.pricing_changed',
    target: { type: 'company' | 'product'; id: string; label?: string | null },
    metadata: Record<string, unknown>,
  ) {
    if (!this.audit) return;
    await recordSafely(this.audit, {
      tenantId: req.authContext!.activeTenantId,
      action,
      target,
      metadata,
    });
  }

  private async recordImport(
    req: RequestWithAuthContext,
    companyId: string,
    source: 'spreadsheet' | 'purchase_xml',
    result: ProductImportResult,
  ) {
    if (result.dryRun) return;
    await this.record(
      req,
      'product.imported',
      { type: 'company', id: companyId },
      {
        source,
        created: result.totals.created,
        updated: result.totals.updated,
      },
    );
  }

  private requireAuthContext(req: RequestWithAuthContext): AuthContext {
    const context = req.authContext;
    if (!context)
      throw new UnauthorizedException({
        code: 'TENANT_CONTEXT_REQUIRED',
        message: 'Authentication context is required',
      });
    return context;
  }

  /** The company must belong to the active tenant and environment. */
  private async scope(companyId: string, req: RequestWithAuthContext) {
    return (await this.scopedCompany(companyId, req)).tenantId;
  }

  private async scopedCompany(companyId: string, req: RequestWithAuthContext) {
    const context = this.requireAuthContext(req);
    const company = await this.companies.findById(
      companyId,
      context.activeTenantId,
      executionEnvironment(context),
    );
    return { tenantId: context.activeTenantId, taxId: company.taxId };
  }

  @Get()
  @ApiKeyEndpoint()
  @RequirePermission(['nfse.invoices.view', 'nfe.documents.view'])
  @ApiOperation({
    summary:
      'List the favorite services of a company (`?kind=product` lists the products)',
  })
  @ApiQuery({ name: 'kind', required: false, enum: ['service', 'product'] })
  async list(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @Query('kind') kind?: string,
  ): Promise<DataEnvelope<ServiceFavorite[]>> {
    const tenantId = await this.scope(companyId, req);
    return data(await this.favorites.list(companyId, tenantId, kindOf(kind)));
  }

  @Post()
  @ApiKeyEndpoint()
  @RequirePermission(['nfse.invoices.issue', 'nfe.documents.issue'])
  @ApiOperation({
    summary:
      'Save a favorite service for the company, or a product with `kind: "product"`',
  })
  async create(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() dto: CreateServiceFavoriteDto,
    @Req() req: RequestWithAuthContext,
  ): Promise<DataEnvelope<ServiceFavorite>> {
    const tenantId = await this.scope(companyId, req);
    return data(
      await this.favorites.create(companyId, tenantId, toNewFavorite(dto)),
    );
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('products/import')
  @HttpCode(200)
  @ApiKeyEndpoint()
  @RequirePermission(['nfse.invoices.issue', 'nfe.documents.issue'])
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        dryRun: { type: 'string', enum: ['true', 'false'] },
      },
    },
  })
  @UseInterceptors(
    MapUploadLimitInterceptor,
    FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_BYTES } }),
  )
  @ApiOperation({
    summary: 'Import the product catalog from a CSV or Excel spreadsheet',
    description:
      'Columns: descricao, ncm and preco (required); codigo, gtin, cest, cfop, unidade, csosn and origem (optional). ' +
      'A product whose description already exists is updated. With `dryRun=true` nothing is saved and the answer is the preview. ' +
      'Invalid rows are skipped; up to 1,000 rows and 10 MB.',
  })
  async importProducts(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @UploadedFile() file: UploadedImportFile | undefined,
    @Body('dryRun') dryRun?: string,
  ): Promise<DataEnvelope<ProductImportResult>> {
    const tenantId = await this.scope(companyId, req);
    if (!file) throw new ImportFileInvalidError();
    const result = await this.productImport.import({
      companyId,
      tenantId,
      fileName: file.originalname,
      bytes: file.buffer,
      dryRun: dryRun === 'true' || dryRun === '1',
    });
    await this.recordImport(req, companyId, 'spreadsheet', result);
    return data(result);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('products/import-xml')
  @HttpCode(200)
  @ApiKeyEndpoint()
  @RequirePermission(['nfse.invoices.issue', 'nfe.documents.issue'])
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['files'],
      properties: {
        files: { type: 'array', items: { type: 'string', format: 'binary' } },
        markupPercent: { type: 'string' },
        addToStock: { type: 'string', enum: ['true', 'false'] },
        dryRun: { type: 'string', enum: ['true', 'false'] },
      },
    },
  })
  @UseInterceptors(
    MapUploadLimitInterceptor,
    FilesInterceptor('files', MAX_PURCHASE_FILES, {
      limits: { fileSize: MAX_IMPORT_BYTES },
    }),
  )
  @ApiOperation({
    summary: 'Save products from the XML of NF-e bought from suppliers',
  })
  async importPurchaseXml(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
    @UploadedFiles() files: UploadedImportFile[] | undefined,
    @Body('markupPercent') markup?: string,
    @Body('dryRun') dryRun?: string,
    @Body('addToStock') addToStock?: string,
  ): Promise<DataEnvelope<ProductImportResult>> {
    const company = await this.scopedCompany(companyId, req);
    const markupPercent = markup?.trim()
      ? Number(markup.trim().replace(',', '.'))
      : 0;
    if (
      !Number.isFinite(markupPercent) ||
      markupPercent < 0 ||
      markupPercent > MAX_MARKUP_PERCENT
    )
      throw new BadRequestException({
        code: 'ERROR_VALIDATION',
        message: `markupPercent goes from 0 to ${MAX_MARKUP_PERCENT}`,
      });
    const result = await this.productImport.importXml({
      companyId,
      tenantId: company.tenantId,
      companyTaxId: company.taxId,
      files: (files ?? []).map((file) => ({
        name: file.originalname,
        bytes: file.buffer,
      })),
      markupPercent,
      addToStock: addToStock === 'true' || addToStock === '1',
      dryRun: dryRun === 'true' || dryRun === '1',
    });
    await this.recordImport(req, companyId, 'purchase_xml', result);
    return data(result);
  }

  @Put(':favoriteId/stock')
  @ApiKeyEndpoint()
  @RequirePermission(['nfse.invoices.issue', 'nfe.documents.issue'])
  @ApiOperation({
    summary:
      'Set the counted stock and the low-stock minimum of a product (`quantity: null` stops tracking)',
  })
  async adjustStock(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('favoriteId', new ParseUUIDPipe()) favoriteId: string,
    @Body() dto: AdjustStockDto,
    @Req() req: RequestWithAuthContext,
  ): Promise<DataEnvelope<ServiceFavorite>> {
    const tenantId = await this.scope(companyId, req);
    const product = await this.favorites.adjustStock(
      favoriteId,
      companyId,
      tenantId,
      { quantity: dto.quantity, min: dto.min ?? null, note: dto.note || null },
    );
    await this.record(
      req,
      'product.stock_adjusted',
      { type: 'product', id: favoriteId, label: product.description },
      { quantity: dto.quantity ?? null, min: dto.min ?? null },
    );
    return data(product);
  }

  @Put(':favoriteId/pricing')
  @ApiKeyEndpoint()
  @RequirePermission(['nfse.invoices.issue', 'nfe.documents.issue'])
  @ApiOperation({
    summary:
      'Set the unit cost and the sale price of a product (`costPrice: null` clears the cost)',
  })
  async setPricing(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('favoriteId', new ParseUUIDPipe()) favoriteId: string,
    @Body() dto: SetProductPricingDto,
    @Req() req: RequestWithAuthContext,
  ): Promise<DataEnvelope<ServiceFavorite>> {
    const tenantId = await this.scope(companyId, req);
    const product = await this.favorites.setPricing(
      favoriteId,
      companyId,
      tenantId,
      { costPrice: dto.costPrice, unitPrice: dto.unitPrice },
    );
    await this.record(
      req,
      'product.pricing_changed',
      { type: 'product', id: favoriteId, label: product.description },
      { costPrice: dto.costPrice, unitPrice: dto.unitPrice },
    );
    return data(product);
  }

  /** Panel only (not in the public contract): the stock position of a day, for the year-end inventory. */
  @Get('inventory')
  @ApiExcludeEndpoint()
  @RequirePermission(['nfse.invoices.view', 'nfe.documents.view'])
  @ApiOperation({
    summary:
      'The products on hand at the end of a day, valued at their unit cost',
  })
  async inventory(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: InventoryQueryDto,
    @Req() req: RequestWithAuthContext,
  ): Promise<DataEnvelope<Inventory>> {
    const tenantId = await this.scope(companyId, req);
    return data(
      await this.favorites.inventory(
        companyId,
        tenantId,
        query.date ?? defaultInventoryDate(),
      ),
    );
  }

  @Get(':favoriteId/stock-movements')
  @ApiKeyEndpoint()
  @RequirePermission(['nfse.invoices.view', 'nfe.documents.view'])
  @ApiOperation({
    summary:
      'The latest stock movements of a product (sales, cancellations, purchases and counts)',
  })
  async stockMovements(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('favoriteId', new ParseUUIDPipe()) favoriteId: string,
    @Req() req: RequestWithAuthContext,
  ): Promise<DataEnvelope<StockMovement[]>> {
    const tenantId = await this.scope(companyId, req);
    return data(
      await this.favorites.stockMovements(favoriteId, companyId, tenantId),
    );
  }

  @Delete(':favoriteId')
  @ApiKeyEndpoint()
  @RequirePermission(['nfse.invoices.issue', 'nfe.documents.issue'])
  @ApiOperation({ summary: 'Remove a favorite (service or product)' })
  async remove(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('favoriteId', new ParseUUIDPipe()) favoriteId: string,
    @Req() req: RequestWithAuthContext,
  ): Promise<DataEnvelope<{ deleted: true }>> {
    const tenantId = await this.scope(companyId, req);
    await this.favorites.delete(favoriteId, companyId, tenantId);
    return data({ deleted: true });
  }
}
