import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { data, type DataEnvelope } from '@/shared/http/response';
import {
  PlatformEmailsService,
  type PlatformEmailRow,
} from '../application/platform-emails.service';
import {
  PlatformAdminRoute,
  type RequestWithPlatformAdmin,
} from '../platform-admin.guard';
import {
  PlatformEmailsQueryDto,
  PlatformReceiptResendDto,
} from './platform-emails.dto';

const uuidPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new NotFoundException({
      code: 'RESOURCE_NOT_FOUND',
      message: 'Resource not found',
    }),
});

/** Admin → E-mails: the last 30 days of e-mails put on the queue and what happened to each. */
@PlatformAdminRoute()
@Controller('platform')
export class PlatformEmailsController {
  constructor(private readonly emails: PlatformEmailsService) {}

  @Get('emails')
  async list(
    @Query() query: PlatformEmailsQueryDto,
  ): Promise<DataEnvelope<PlatformEmailRow[]>> {
    return data(await this.emails.emails(query));
  }
}

/** "Reenviar recibo" of an account's payment. Not registered in self-hosted mode (no billing). */
@PlatformAdminRoute()
@Controller('platform/tenants')
export class PlatformTenantPaymentsController {
  constructor(private readonly emails: PlatformEmailsService) {}

  @Post(':tenantId/payments/:paymentId/receipt')
  @HttpCode(200)
  async resend(
    @Req() req: RequestWithPlatformAdmin,
    @Param('tenantId', uuidPipe) tenantId: string,
    @Param('paymentId', uuidPipe) paymentId: string,
    @Body() body: PlatformReceiptResendDto,
  ): Promise<DataEnvelope<{ paymentId: string; sentTo: string[] }>> {
    return data(
      await this.emails.resendReceipt(
        req.platformAdmin!,
        tenantId,
        paymentId,
        body.reason,
      ),
    );
  }
}
