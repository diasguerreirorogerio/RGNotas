import {
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { TenantPermission } from '@/modules/auth/domain/permission';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { todayInEstablishmentTimezone } from '@/shared/dates/date-time';
import { data } from '@/shared/http/response';
import { NcmCatalog } from '../domain/fiscal/ncm-catalog.port';

const PERMISSIONS: TenantPermission[] = [
  'nfse.invoices.view',
  'nfe.documents.view',
];

/**
 * Search of the NCM table, to fill a product or an item: by code ("6109", "6109.10.00") or by words
 * ("camiseta algodão"). Panel only (not part of the public API); nothing is fetched outside.
 */
@ApiExcludeController()
@Controller('ncm')
export class NcmController {
  constructor(private readonly catalog: NcmCatalog) {}

  @Get()
  @RequirePermission(PERMISSIONS)
  async search(
    @Query('q') q: string | undefined,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
  ) {
    const text = (q ?? '').slice(0, 120);
    return data(
      text.trim().length < 2
        ? { status: 'ok', source: null, updatedAt: null, items: [] }
        : await this.catalog.search(text, Math.min(Math.max(limit, 1), 50)),
    );
  }

  @Get(':code')
  @RequirePermission(PERMISSIONS)
  async check(@Param('code') code: string) {
    return data(await this.catalog.check(code, todayInEstablishmentTimezone()));
  }
}
