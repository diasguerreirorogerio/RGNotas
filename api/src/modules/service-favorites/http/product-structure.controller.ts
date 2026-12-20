import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { CompanyService } from '@/modules/company/application/company.service';
import { data } from '@/shared/http/response';
import type { DataEnvelope } from '@/shared/http/response';
import {
  ProductStructureNotFoundError,
  ProductStructureService,
} from '../application/product-structure.service';
import { ProductStructureError } from '../domain/product-structure';
import type {
  KitComponent,
  ProductStructure,
  ProductVariant,
} from '../domain/product-structure';
import { CreateVariantsDto, SetKitDto } from './product-structure.dto';


/** The domain's errors as the API's 400 and 404 answers. */
async function answer<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ProductStructureNotFoundError)
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        code: error.code,
        message: error.message,
      });
    if (error instanceof ProductStructureError)
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: error.code,
        message: error.message,
      });
    throw error;
  }
}

/**
 * Dashboard → Produtos: the size/colour grid of a product and the products a kit is made of.
 * Kept out of the public API.
 */
@Controller('companies/:companyId/product-structure')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class ProductStructureController {
  constructor(
    private readonly structures: ProductStructureService,
    private readonly companies: CompanyService,
  ) {}

  private async scope(
    companyId: string,
    req: RequestWithAuthContext,
  ): Promise<string> {
    const auth = req.authContext!;
    await this.companies.findById(
      companyId,
      auth.activeTenantId,
      executionEnvironment(auth),
    );
    return auth.activeTenantId;
  }

  @Get()
  @RequirePermission(['nfse.invoices.view', 'nfe.documents.view'])
  async structure(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
  ): Promise<DataEnvelope<ProductStructure>> {
    const tenantId = await this.scope(companyId, req);
    return data(await this.structures.structure(companyId, tenantId));
  }

  @Post(':productId/variants')
  @RequirePermission(['nfse.invoices.issue', 'nfe.documents.issue'])
  async createVariants(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: CreateVariantsDto,
    @Req() req: RequestWithAuthContext,
  ): Promise<DataEnvelope<ProductVariant[]>> {
    const tenantId = await this.scope(companyId, req);
    return data(
      await answer(() =>
        this.structures.createVariants(productId, companyId, tenantId, {
          sizes: dto.sizes,
          colors: dto.colors,
        }),
      ),
    );
  }

  @Put(':productId/kit')
  @RequirePermission(['nfse.invoices.issue', 'nfe.documents.issue'])
  async setKit(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: SetKitDto,
    @Req() req: RequestWithAuthContext,
  ): Promise<DataEnvelope<KitComponent[]>> {
    const tenantId = await this.scope(companyId, req);
    return data(
      await answer(() =>
        this.structures.setKit(
          productId,
          companyId,
          tenantId,
          dto.items.map((item) => ({
            componentId: item.productId,
            quantity: item.quantity,
          })),
        ),
      ),
    );
  }
}
