import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { data, type DataEnvelope } from '@/shared/http/response';
import type { StripeCheckResult } from '@/modules/payment-settings/application/stripe-setup.service';
import type { WooviCheckResult } from '@/modules/payment-settings/application/woovi-setup.service';
import type { EfiCheckResult } from '@/modules/payment-settings/application/efi-setup.service';
import { PlatformPaymentSettingsService } from '../application/platform-payment-settings.service';
import { PlatformPixKeyPaymentsReadRepository } from '../infra/read/platform-pix-key-payments.read-repository';
import {
  PlatformAdminRoute,
  type RequestWithPlatformAdmin,
} from '../platform-admin.guard';
import type { StatementReview } from '@/modules/billing/application/pix-key-payments.service';
import type {
  PlatformPaymentSettings,
  PlatformPixKeyPayment,
} from '../platform-admin.contract';
import {
  PixKeyConfirmDto,
  PixKeyPaymentParams,
  PixKeyStatementDto,
  PlatformPaymentSettingsDto,
  PlatformDeploymentModeDto,
} from './platform-payment-settings.dto';

/** Admin → Cobrança. Keys go in, never out: the answer only says where a secret comes from. */
@PlatformAdminRoute()
@Controller('platform/payment-settings')
export class PlatformPaymentSettingsController {
  constructor(
    private readonly settings: PlatformPaymentSettingsService,
    private readonly pixKeyReads: PlatformPixKeyPaymentsReadRepository,
  ) {}

  @Get()
  async get(): Promise<DataEnvelope<PlatformPaymentSettings>> {
    return data(await this.settings.get());
  }

  @Put()
  async update(
    @Req() req: RequestWithPlatformAdmin,
    @Body() body: PlatformPaymentSettingsDto,
  ): Promise<DataEnvelope<PlatformPaymentSettings>> {
    return data(await this.settings.update(req.platformAdmin!, { ...body }));
  }

  /** Cloud or self-hosted; the API and the worker restart by themselves to apply it. */
  @Put('deployment-mode')
  async deploymentMode(
    @Req() req: RequestWithPlatformAdmin,
    @Body() body: PlatformDeploymentModeDto,
  ): Promise<DataEnvelope<PlatformPaymentSettings>> {
    return data(
      await this.settings.setDeploymentMode(req.platformAdmin!, body.mode),
    );
  }

  @Post('stripe/check')
  @HttpCode(200)
  async check(): Promise<DataEnvelope<StripeCheckResult>> {
    return data(await this.settings.check());
  }

  @Post('stripe/provision')
  @HttpCode(200)
  async provision(
    @Req() req: RequestWithPlatformAdmin,
  ): Promise<DataEnvelope<StripeCheckResult>> {
    return data(await this.settings.provision(req.platformAdmin!));
  }

  @Post('woovi/check')
  @HttpCode(200)
  async wooviCheck(): Promise<DataEnvelope<WooviCheckResult>> {
    return data(await this.settings.wooviCheck());
  }

  @Post('woovi/provision')
  @HttpCode(200)
  async wooviProvision(
    @Req() req: RequestWithPlatformAdmin,
  ): Promise<DataEnvelope<WooviCheckResult>> {
    return data(await this.settings.wooviProvision(req.platformAdmin!));
  }

  @Post('efi/check')
  @HttpCode(200)
  async efiCheck(): Promise<DataEnvelope<EfiCheckResult>> {
    return data(await this.settings.efiCheck());
  }

  /** Points the Efí Pix key's notifications to us, with a new secret token. */
  @Post('efi/provision')
  @HttpCode(200)
  async efiProvision(
    @Req() req: RequestWithPlatformAdmin,
  ): Promise<DataEnvelope<EfiCheckResult>> {
    return data(await this.settings.efiProvision(req.platformAdmin!));
  }

  /** Static Pix to the admin's own key, waiting for confirmation (and the last week's). */
  @Get('pix-key/payments')
  async pixKeyPayments(): Promise<DataEnvelope<PlatformPixKeyPayment[]>> {
    return data(await this.pixKeyReads.list(new Date()));
  }

  @Post('pix-key/payments/:id/confirm')
  @HttpCode(200)
  async confirmPixKey(
    @Req() req: RequestWithPlatformAdmin,
    @Param() params: PixKeyPaymentParams,
    @Body() body: PixKeyConfirmDto,
  ): Promise<DataEnvelope<{ id: string; status: 'paid' }>> {
    return data(
      await this.settings.confirmPixKey(
        req.platformAdmin!,
        params.id,
        body.statementRef?.trim() || null,
      ),
    );
  }

  @Post('pix-key/payments/:id/reject')
  @HttpCode(200)
  async rejectPixKey(
    @Req() req: RequestWithPlatformAdmin,
    @Param() params: PixKeyPaymentParams,
  ): Promise<DataEnvelope<{ id: string; status: 'cancelled' }>> {
    return data(
      await this.settings.rejectPixKey(req.platformAdmin!, params.id),
    );
  }

  /** Reads a bank statement and proposes which payments it settles; confirms nothing by itself. */
  @Post('pix-key/statement')
  @HttpCode(200)
  async reviewStatement(
    @Body() body: PixKeyStatementDto,
  ): Promise<DataEnvelope<StatementReview>> {
    return data(await this.settings.reviewStatement(body.content));
  }
}
