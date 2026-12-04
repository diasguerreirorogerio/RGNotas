import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { data, type DataEnvelope } from '@/shared/http/response';
import { PlatformCouponsService } from '../application/platform-coupons.service';
import {
  PlatformAdminRoute,
  type RequestWithPlatformAdmin,
} from '../platform-admin.guard';
import type { PlatformCoupon } from '../platform-admin.contract';
import {
  PlatformCouponCreateDto,
  PlatformCouponUpdateDto,
} from './platform-coupons.dto';

/** Admin → Cupons. Not registered in self-hosted mode (no billing). */
@PlatformAdminRoute()
@Controller('platform/coupons')
export class PlatformCouponsController {
  constructor(private readonly coupons: PlatformCouponsService) {}

  @Get()
  async list(): Promise<DataEnvelope<PlatformCoupon[]>> {
    return data(await this.coupons.list());
  }

  @Post()
  async create(
    @Req() req: RequestWithPlatformAdmin,
    @Body() body: PlatformCouponCreateDto,
  ): Promise<DataEnvelope<PlatformCoupon>> {
    return data(await this.coupons.create(req.platformAdmin!, body));
  }

  @Put(':id')
  async update(
    @Req() req: RequestWithPlatformAdmin,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PlatformCouponUpdateDto,
  ): Promise<DataEnvelope<PlatformCoupon>> {
    return data(await this.coupons.update(req.platformAdmin!, id, body));
  }
}
