import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { CompanyService } from '@/modules/company/application/company.service';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  buildProductSales,
  ProductSalesPeriodError,
  ProductSalesRepository,
  salesPeriod,
  type ProductSalesReport,
} from '../domain/product-sales';

/** Vendas por produto: what sold in a period, what came back and what did not sell. Read-only. */
@Injectable()
export class ProductSalesService {
  constructor(
    private readonly companies: CompanyService,
    private readonly repository: ProductSalesRepository,
  ) {}

  async report(
    companyId: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    from: string | undefined,
    to: string | undefined,
  ): Promise<ProductSalesReport> {
    const period = periodOf(from, to);
    await this.companies.findById(companyId, tenantId, environment);
    const scope = { ...period, tenantId, environment, companyId };
    const [rows, catalog] = await Promise.all([
      this.repository.rows(scope),
      this.repository.catalog(scope),
    ]);
    return buildProductSales(period, rows, catalog);
  }
}

function periodOf(from: string | undefined, to: string | undefined) {
  try {
    return salesPeriod(from, to);
  } catch (cause) {
    if (cause instanceof ProductSalesPeriodError)
      throw new UnprocessableEntityException({
        code: 'PRODUCT_SALES_PERIOD_INVALID',
        message: `Invalid period: ${cause.message}`,
      });
    throw cause;
  }
}
