import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ApiKeyEndpoint } from '@/modules/auth/api-key-endpoint.decorator';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import { PublicRoute } from '@/modules/auth/application/public-route.decorator';
import { RoutePermissionService } from '@/modules/auth/application/route-permission.service';
import type { TenantPermission } from '@/modules/auth/domain/permission';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequireDocumentPermission } from '@/modules/auth/require-permission.decorator';
import { data } from '@/shared/http/response';
import { RawResponse } from '@/shared/http/response.interceptor';
import {
  PixChargeService,
  type DocumentGuard,
  type EfiPixEvent,
  type WooviPixEvent,
} from '../application/pix-charge.service';
import { CreatePixChargeDto } from './receivables.dto';

const ISSUE = {
  nfse: 'nfse.invoices.issue',
  nfe: 'nfe.documents.issue',
} as const;
const VIEW = { nfse: 'nfse.invoices.view', nfe: 'nfe.documents.view' } as const;

/** "Cobrar com Pix" on an NFS-e, NF-e or NFC-e. */
@Controller('invoices')
@UseGuards(ExecutionEnvironmentGuard)
@ApiTags('invoices')
export class PixChargeController {
  private readonly permissions = new RoutePermissionService();

  constructor(private readonly charges: PixChargeService) {}

  private guard(
    req: RequestWithAuthContext,
    gate: { nfse: TenantPermission; nfe: TenantPermission },
  ): DocumentGuard {
    return (type) => {
      const permission = type === 'nfse' ? gate.nfse : gate.nfe;
      if (!this.permissions.hasPermission(req.authContext!, permission))
        throw new ForbiddenException({
          code: 'PERMISSION_DENIED',
          message: `One of these permissions is required: "${permission}"`,
        });
    };
  }

  @Post(':id/pix-charge')
  @HttpCode(200)
  @ApiKeyEndpoint()
  @RequireDocumentPermission(ISSUE)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Charge an authorized invoice by Pix',
    description:
      "Creates a Pix charge (QR Code, copia e cola and payment link) in the company's own Woovi account, for the note total or `amountCents`. A note with an open charge returns it (`created: false`). It is marked paid automatically when the customer pays. `sendEmail` or `email` sends it to the customer. Without a connected Woovi account: 409 PIX_ACCOUNT_MISSING. `boleto: true` makes a boleto with Pix at Efí instead (Efí account only, R$ 5,00 or more, customer with CPF or CNPJ on the note).",
  })
  async create(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CreatePixChargeDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const auth = req.authContext!;
    return data(
      await this.charges.create(
        id,
        auth.activeTenantId,
        executionEnvironment(auth),
        dto ?? {},
        this.guard(req, ISSUE),
      ),
    );
  }

  @Get(':id/pix-charge')
  @ApiKeyEndpoint()
  @RequireDocumentPermission(VIEW)
  @ApiOperation({
    summary: 'Get the Pix charge of an invoice',
    description:
      'The latest charge of the note (`null` when there is none). `refresh=true` asks Woovi about an open one, in case the payment notice was missed.',
  })
  async get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('refresh') refresh: string | undefined,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const auth = req.authContext!;
    return data(
      await this.charges.get(
        id,
        auth.activeTenantId,
        executionEnvironment(auth),
        refresh === 'true' || refresh === '1',
        this.guard(req, VIEW),
      ),
    );
  }

  @Delete(':id/pix-charge')
  @HttpCode(200)
  @ApiKeyEndpoint()
  @RequireDocumentPermission(ISSUE)
  @ApiOperation({
    summary: 'Cancel the open Pix charge of an invoice',
    description:
      'The QR Code stops working. A charge the customer already paid answers 409 PIX_CHARGE_ALREADY_PAID and is marked paid.',
  })
  async cancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
  ) {
    const auth = req.authContext!;
    await this.charges.cancel(
      id,
      auth.activeTenantId,
      executionEnvironment(auth),
      this.guard(req, ISSUE),
    );
    return data(null);
  }
}

/** Woovi calls this when a note's charge is paid, with the token registered for the account. */
@Controller('webhooks/woovi-pix')
@PublicRoute()
@RawResponse()
export class PixChargeWebhookController {
  constructor(private readonly charges: PixChargeService) {}

  @Post(':accountId')
  @HttpCode(200)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async receive(
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() body: WooviPixEvent,
  ) {
    return this.charges.handleWebhook(accountId, authorization, body ?? {});
  }
}

/**
 * Efí calls this when Pix reach the company's key. Registered as `<url>/<token>?ignorar=` without
 * mTLS towards us, so the secret token in the path proves the sender (Efí may add `/pix`); each
 * txid is confirmed with Efí before anything is marked paid.
 */
@Controller('webhooks/efi-pix-account')
@PublicRoute()
@RawResponse()
export class EfiPixChargeWebhookController {
  constructor(private readonly charges: PixChargeService) {}

  @Post([':accountId/:token', ':accountId/:token/pix'])
  @HttpCode(200)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async receive(
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Param('token') token: string,
    @Body() body: EfiPixEvent,
  ) {
    return this.charges.handleEfiWebhook(accountId, token, body ?? {});
  }
}

/**
 * Efí calls this when a boleto changes (`notification=<token>` in the body, which we do not need).
 * The path carries the charge's own secret token; Efí itself is asked whether it is paid.
 */
@Controller('webhooks/efi-billet')
@PublicRoute()
@RawResponse()
export class EfiBilletWebhookController {
  constructor(private readonly charges: PixChargeService) {}

  @Post(':customUuid/:token')
  @HttpCode(200)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async receive(
    @Param('customUuid', new ParseUUIDPipe()) customUuid: string,
    @Param('token') token: string,
  ) {
    return this.charges.handleEfiBilletWebhook(customUuid, token);
  }
}
