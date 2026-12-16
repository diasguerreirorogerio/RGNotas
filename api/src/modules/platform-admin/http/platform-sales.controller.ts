import { Controller, Get, Query } from '@nestjs/common';
import { data, type DataEnvelope } from '@/shared/http/response';
import {
  fillSalesSeries,
  salesRange,
} from '../application/platform-sales.service';
import { PlatformSalesReadRepository } from '../infra/read/platform-sales.read-repository';
import type {
  PlatformSalesPayment,
  PlatformSalesReport,
} from '../platform-admin.contract';
import { PlatformAdminRoute } from '../platform-admin.guard';
import { PlatformSalesQueryDto } from './platform-sales.dto';

/** Admin → Vendas: what was paid in a period, and the lines of the CSV. Reads only. */
@PlatformAdminRoute()
@Controller('platform/sales')
export class PlatformSalesController {
  constructor(private readonly sales: PlatformSalesReadRepository) {}

  @Get()
  async report(
    @Query() query: PlatformSalesQueryDto,
  ): Promise<DataEnvelope<PlatformSalesReport>> {
    return data(fillSalesSeries(await this.sales.snapshot(salesRange(query))));
  }

  @Get('payments')
  async payments(
    @Query() query: PlatformSalesQueryDto,
  ): Promise<DataEnvelope<PlatformSalesPayment[]>> {
    return data(await this.sales.list(salesRange(query)));
  }
}
