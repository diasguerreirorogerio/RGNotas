import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Put,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { ApiKeyEndpoint } from '@/modules/auth/api-key-endpoint.decorator';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { data } from '@/shared/http/response';
import {
  NfeSequenceService,
  type NfeModel,
} from '../application/nfe-sequence.service';

export class SetNfeNextNumberDto {
  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: 999_999_999,
    example: 1201,
    description:
      'The number the next note of this series takes. It can only move forward: it must be greater than every number already emitted, reserved or inutilized in the series.',
  })
  @IsInt()
  @Min(1)
  @Max(999_999_999)
  nextNumber!: number;
}

function modelOf(value: number): NfeModel {
  if (value === 55 || value === 65) return value;
  throw new UnprocessableEntityException({
    code: 'NFE_MODEL_INVALID',
    message: 'model must be 55 (NF-e) or 65 (NFC-e)',
  });
}

function seriesOf(value: number): number {
  if (Number.isInteger(value) && value >= 0 && value <= 999) return value;
  throw new UnprocessableEntityException({
    code: 'NFE_SERIES_INVALID',
    message: 'series must be between 0 and 999',
  });
}

/** The NF-e (55) and NFC-e (65) numbering of a company, per series. */
@UseGuards(ExecutionEnvironmentGuard)
@ApiTags('companies')
@Controller('companies/:id/nfe-sequences')
export class NfeSequenceController {
  constructor(private readonly service: NfeSequenceService) {}

  @Get()
  @ApiKeyEndpoint()
  @RequirePermission('nfe.documents.view')
  @ApiOperation({
    summary: 'List the NF-e and NFC-e numbering of the company, per series',
  })
  async list(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuthContext,
  ) {
    const context = req.authContext!;
    return data(
      await this.service.list(
        id,
        context.activeTenantId,
        executionEnvironment(context),
      ),
    );
  }

  @Put(':model/:series')
  @ApiKeyEndpoint()
  @RequirePermission('nfe.documents.manage')
  @ApiOperation({
    summary: 'Set the next number of an NF-e or NFC-e series',
    description:
      'Use it when the company already issued notes in another system, so the next note does not repeat a number the SEFAZ has (rejection 539). It only moves forward: a number already emitted, reserved or inutilized answers 422 NFE_NUMBER_BELOW_CURRENT.',
  })
  async setNext(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('model', new ParseIntPipe()) model: number,
    @Param('series', new ParseIntPipe()) series: number,
    @Body() dto: SetNfeNextNumberDto,
    @Req() req: RequestWithAuthContext,
  ) {
    const context = req.authContext!;
    return data(
      await this.service.setNext(
        id,
        context.activeTenantId,
        executionEnvironment(context),
        {
          model: modelOf(model),
          series: seriesOf(series),
          nextNumber: dto.nextNumber,
        },
      ),
    );
  }
}
