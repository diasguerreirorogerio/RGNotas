import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  type RawBodyRequest,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import { PublicRoute } from '@/modules/auth/application/public-route.decorator';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { data } from '@/shared/http/response';
import { RawResponse } from '@/shared/http/response.interceptor';
import { OnlineStoreService } from '../application/online-store.service';
import type { OnlineStoreScope } from '../domain/online-order';
import {
  ConnectOnlineStoreDto,
  LinkOnlineOrderNoteDto,
  ListOnlineOrdersQueryDto,
  SetOnlineOrderStatusDto,
} from './online-store.dto';

const MAX_WEBHOOK_BYTES = 64 * 1024;

/** Dashboard → Loja virtual: the connected store and its paid orders. Kept out of the public API. */
@Controller()
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class OnlineStoreController {
  constructor(private readonly store: OnlineStoreService) {}

  private scope(req: RequestWithAuthContext): OnlineStoreScope {
    const auth = req.authContext!;
    return {
      tenantId: auth.activeTenantId,
      environment: executionEnvironment(auth),
    };
  }

  @Get('online-stores')
  @RequirePermission('nfe.documents.view')
  async connections(@Req() req: RequestWithAuthContext) {
    return data(await this.store.connections(this.scope(req)));
  }

  @Post('online-stores')
  @RequirePermission('integrations.manage')
  async connect(
    @Body() dto: ConnectOnlineStoreDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.store.connect(this.scope(req), {
        companyId: dto.companyId,
        storeId: dto.storeId,
        accessToken: dto.accessToken.trim(),
        appSecret: dto.appSecret.trim(),
      }),
    );
  }

  @Delete('online-stores/:id')
  @HttpCode(200)
  @RequirePermission('integrations.manage')
  async disconnect(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
  ) {
    await this.store.disconnect(this.scope(req), id);
    return data(null);
  }

  @Get('online-orders')
  @RequirePermission('nfe.documents.view')
  async orders(
    @Query() query: ListOnlineOrdersQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.store.orders(this.scope(req), query.status));
  }

  @Get('online-orders/:id')
  @RequirePermission('nfe.documents.view')
  async order(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(await this.store.order(this.scope(req), id));
  }

  @Post('online-orders/:id/status')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async setStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SetOnlineOrderStatusDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(await this.store.setStatus(this.scope(req), id, dto.status));
  }

  /** The NF-e issued from the order: called by the new-note page once the note is accepted. */
  @Post('online-orders/:id/note')
  @HttpCode(200)
  @RequirePermission('nfe.documents.issue')
  async linkNote(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: LinkOnlineOrderNoteDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.store.linkNote(this.scope(req), id, dto.documentId),
    );
  }
}

/** The store's webhook: public, signed by the Nuvemshop app's secret. */
@Controller('online-stores/inbound')
@PublicRoute()
@RawResponse()
@ApiExcludeController()
export class OnlineStoreInboundController {
  constructor(private readonly store: OnlineStoreService) {}

  @Post(':publicId')
  @HttpCode(200)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async receive(
    @Param('publicId') publicId: string,
    @Req() req: RawBodyRequest<Request>,
  ): Promise<{ received: true }> {
    const rawBody =
      req.rawBody ?? (Buffer.isBuffer(req.body) ? req.body : undefined);
    if (!rawBody)
      throw new BadRequestException({
        code: 'ONLINE_STORE_INVALID',
        message: 'Raw body required',
      });
    if (rawBody.length > MAX_WEBHOOK_BYTES)
      throw new PayloadTooLargeException({
        code: 'ONLINE_STORE_INVALID',
        message: 'Webhook body too large',
      });
    if (!/^[A-Za-z0-9_-]{10,40}$/.test(publicId))
      throw new BadRequestException({
        code: 'ONLINE_STORE_INVALID',
        message: 'Invalid address',
      });
    const header = req.headers['x-linkedstore-hmac-sha256'];
    await this.store.receive(
      publicId,
      rawBody,
      Array.isArray(header) ? header[0] : header,
    );
    return { received: true };
  }
}
