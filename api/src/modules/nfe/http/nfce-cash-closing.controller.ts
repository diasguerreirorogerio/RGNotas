import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ApiKeyEndpoint } from '@/modules/auth/api-key-endpoint.decorator';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { data } from '@/shared/http/response';
import { NfceCashClosingService } from '../application/nfce-cash-closing.service';

/** The cash closing of the quick sale (NFC-e of one day). */
@UseGuards(ExecutionEnvironmentGuard)
@ApiTags('companies')
@Controller('companies/:id/nfce-cash-closing')
export class NfceCashClosingController {
  constructor(private readonly service: NfceCashClosingService) {}

  @Get()
  @ApiKeyEndpoint()
  @RequirePermission('nfe.documents.view')
  @ApiQuery({
    name: 'date',
    required: false,
    example: '2026-12-10',
    description: 'YYYY-MM-DD, São Paulo time. Today when absent.',
  })
  @ApiOperation({ summary: 'Cash closing: the NFC-e of one day' })
  async get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('date') date: string | undefined,
    @Req() req: RequestWithAuthContext,
  ) {
    const context = req.authContext!;
    return data(
      await this.service.close(
        id,
        context.activeTenantId,
        executionEnvironment(context),
        typeof date === 'string' ? date : undefined,
      ),
    );
  }
}
