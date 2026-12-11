import { timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  HttpCode,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { RawResponse } from '@/shared/http/response.interceptor';
import { PublicRoute } from '@/modules/auth/application/public-route.decorator';
import { PaymentSettingsService } from '@/modules/payment-settings/application/payment-settings.service';
import {
  EfiPaymentsService,
  type EfiNotification,
} from '../application/efi-payments.service';

function sameToken(sent: string, expected: string): boolean {
  const a = Buffer.from(sent);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Efí's Pix notifications. Registered as `<url>/<token>?ignorar=` without mTLS towards us, so the
 * secret token in the path is what proves the sender; Efí may also add `/pix` to the path. The
 * body only names txids: each one is confirmed with Efí before anything is paid.
 */
@Controller('webhooks/efi-pix')
@PublicRoute()
@RawResponse()
export class EfiWebhookController {
  constructor(
    private readonly payments: EfiPaymentsService,
    private readonly settings: PaymentSettingsService,
  ) {}

  @Post([':token', ':token/pix'])
  @HttpCode(200)
  async receive(@Param('token') token: string, @Body() body: EfiNotification) {
    const expected = this.settings.efiConfig().webhookToken;
    if (!expected || !sameToken(token ?? '', expected))
      throw new UnauthorizedException({
        code: 'BILLING_WEBHOOK_INVALID',
        message: 'Invalid webhook token',
      });
    await this.payments.handleNotification(body ?? {});
    return { received: true };
  }
}
