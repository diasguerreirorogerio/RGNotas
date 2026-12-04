import { Body, Controller, Get, Param, Post, Put, Req } from '@nestjs/common';
import { data, type DataEnvelope } from '@/shared/http/response';
import { PlatformPlansService } from '../application/platform-plans.service';
import { PlatformPlansReadRepository } from '../infra/read/platform-plans.read-repository';
import {
  PlatformAdminRoute,
  type RequestWithPlatformAdmin,
} from '../platform-admin.guard';
import type {
  PlatformPlan,
  PlatformPlanSaveResult,
} from '../platform-admin.contract';
import {
  PlatformPlanCreateDto,
  PlatformPlanUpdateDto,
} from './platform-plans.dto';

/** Admin → Planos. Not registered in self-hosted mode (no billing). */
@PlatformAdminRoute()
@Controller('platform/plans')
export class PlatformPlansController {
  constructor(
    private readonly plans: PlatformPlansService,
    private readonly counts: PlatformPlansReadRepository,
  ) {}

  @Get()
  async list(): Promise<DataEnvelope<PlatformPlan[]>> {
    return data(await this.plans.list(await this.counts.list(new Date())));
  }

  @Post()
  async create(
    @Req() req: RequestWithPlatformAdmin,
    @Body() body: PlatformPlanCreateDto,
  ): Promise<DataEnvelope<PlatformPlanSaveResult>> {
    return data(await this.plans.create(req.platformAdmin!, body));
  }

  @Put(':slug')
  async update(
    @Req() req: RequestWithPlatformAdmin,
    @Param('slug') slug: string,
    @Body() body: PlatformPlanUpdateDto,
  ): Promise<DataEnvelope<PlatformPlanSaveResult>> {
    return data(
      await this.plans.update(
        req.platformAdmin!,
        slug,
        body,
        await this.counts.list(new Date()),
      ),
    );
  }
}
