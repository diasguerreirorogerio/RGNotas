import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController, ApiProperty } from '@nestjs/swagger';
import { IsNumber, Max, Min } from 'class-validator';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { data } from '@/shared/http/response';
import { MeiReportService } from '../application/mei-report.service';
import { MeiLimitQuery } from './mei-limit.controller';

const reais = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false };

export class SetMeiWithoutNoteDto {
  @ApiProperty({ example: 350, description: 'Resale of goods, in reais.' })
  @IsNumber(reais)
  @Min(0)
  @Max(1_000_000_000)
  commerce!: number;

  @ApiProperty({ example: 0, description: 'Goods the MEI produced, in reais.' })
  @IsNumber(reais)
  @Min(0)
  @Max(1_000_000_000)
  industry!: number;

  @ApiProperty({ example: 120, description: 'Services, in reais.' })
  @IsNumber(reais)
  @Min(0)
  @Max(1_000_000_000)
  services!: number;
}

/** Monthly report of gross revenue of a MEI. Panel only (not part of the public API). */
@ApiExcludeController()
@UseGuards(ExecutionEnvironmentGuard)
@Controller('companies/:id/mei-report')
export class MeiReportController {
  constructor(private readonly reports: MeiReportService) {}

  @Get()
  @RequirePermission('nfse.companies.view')
  async get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: MeiLimitQuery,
    @Req() req: RequestWithAuthContext,
  ) {
    const auth = req.authContext!;
    return data(
      await this.reports.report(
        auth.activeTenantId,
        executionEnvironment(auth),
        id,
        query.year === undefined ? undefined : Number(query.year),
      ),
    );
  }

  @Put(':year/:month/without-note')
  @RequirePermission('nfse.companies.manage')
  async setWithoutNote(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('year', ParseIntPipe) year: number,
    @Param('month', ParseIntPipe) month: number,
    @Body() dto: SetMeiWithoutNoteDto,
    @Req() req: RequestWithAuthContext,
  ) {
    if (year < 2000 || year > 2100 || month < 1 || month > 12)
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'MEI_REPORT_PERIOD_INVALID',
        message: 'Year 2000 to 2100 and month 1 to 12',
      });
    const auth = req.authContext!;
    return data(
      await this.reports.setWithoutNote(
        auth.activeTenantId,
        executionEnvironment(auth),
        id,
        year,
        month,
        dto,
      ),
    );
  }
}
