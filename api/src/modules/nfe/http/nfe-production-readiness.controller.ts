import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { data } from '@/shared/http/response';
import { NfeProductionReadinessService } from '../application/nfe-production-readiness.service';

/** The checklist before NF-e and NFC-e production (panel only; it reads, it turns nothing on). */
@UseGuards(ExecutionEnvironmentGuard)
@ApiTags('companies')
@Controller('companies/:id/nfe-production-readiness')
export class NfeProductionReadinessController {
  constructor(private readonly service: NfeProductionReadinessService) {}

  @Get()
  @RequirePermission('nfe.documents.view')
  @ApiOperation({
    summary:
      'What is done and what is missing before the company can issue NF-e and NFC-e in production',
  })
  async get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
  ) {
    const context = req.authContext!;
    return data(
      await this.service.check(
        id,
        context.activeTenantId,
        executionEnvironment(context),
      ),
    );
  }
}
