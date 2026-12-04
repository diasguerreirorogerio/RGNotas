import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { IPlanRepository } from '../domain/plan.repository';
import {
  TENANT_PLAN_REPOSITORY,
  type ITenantPlanRepository,
} from '../domain/tenant-plan-assignment';
import { SELF_HOSTED_PLAN_SLUG } from './self-hosted-plan-assigner.service';

export const FREE_PLAN_SLUG = 'free';

/**
 * Registered only in `cloud`. An instance that ran as `self_hosted` left every tenant on the
 * unlimited `self-hosted` plan; on startup in cloud they all move to Free and buy a plan or notes
 * from then on (the admin can still grant a plan in Admin → Usuários). Nothing happens when no
 * tenant is on that plan, which is every start after the first.
 */
@Injectable()
export class SelfHostedPlanReleaser implements OnApplicationBootstrap {
  private readonly logger = new Logger(SelfHostedPlanReleaser.name);

  constructor(
    private readonly plans: IPlanRepository,
    @Inject(TENANT_PLAN_REPOSITORY)
    private readonly tenantPlans: ITenantPlanRepository,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.releaseTenants();
  }

  async releaseTenants(): Promise<number> {
    const [selfHosted, free] = await Promise.all([
      this.plans.findBySlug(SELF_HOSTED_PLAN_SLUG),
      this.plans.findBySlug(FREE_PLAN_SLUG),
    ]);
    if (!selfHosted || !free) return 0;
    const moved = await this.tenantPlans.moveTenantsBetween(
      selfHosted.id,
      free.id,
    );
    if (moved > 0)
      this.logger.warn({
        event: 'self_hosted_tenants_moved_to_free',
        moved,
      });
    return moved;
  }
}
