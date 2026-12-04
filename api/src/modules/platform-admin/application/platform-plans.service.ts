import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { StripeSetupService } from '@/modules/payment-settings/application/stripe-setup.service';
import { PlanCatalogService } from '@/modules/plans/application/plan-catalog.service';
import {
  PlanCatalogRepository,
  type PlanCatalogChanges,
  type PlanCatalogRow,
} from '@/modules/plans/domain/plan-catalog.repository';
import {
  DEFAULT_CATALOG,
  NOT_FOR_SALE_SLUGS,
  PLAN_SLUG_PATTERN,
} from '@/modules/plans/domain/plan-catalog';
import { PlatformAdminAuditRepository } from '../infra/platform-admin-audit.repository';
import type {
  PlatformPlan,
  PlatformPlanSaveResult,
  PlatformPlanStripeStatus,
} from '../platform-admin.contract';
import type { PlatformAdminActor } from '../platform-admin.guard';

export type PlanSubscribers = PlatformPlan['subscribers'];

/** Fields Admin → Planos edits; omitted ones stay as they are. */
export type PlanEditInput = {
  name?: string;
  description?: string;
  monthlyPriceCents?: number;
  annualMonthlyCents?: number;
  allowance?: number;
  maxActiveCompanies?: number;
  dailyLimit?: number | null;
  supportTier?: PlatformPlan['supportTier'];
  sellable?: boolean;
  visibility?: PlatformPlan['visibility'];
  featured?: boolean;
  sortOrder?: number;
};

export type PlanCreateInput = PlanEditInput & {
  slug: string;
  name: string;
  monthlyPriceCents: number;
  annualMonthlyCents: number;
  allowance: number;
};

const NO_SUBSCRIBERS: PlanSubscribers = {
  total: 0,
  paying: 0,
  complimentary: 0,
};
const SUPPORT_TIERS = new Set(['community', 'email', 'priority']);
/** Stripe's minimum charge in BRL is R$ 0,50; a plan below R$ 1 is a typo. */
const MIN_PRICE_CENTS = 100;
const MAX_PRICE_CENTS = 10_000_000;

function errorCode(error: unknown): string {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (typeof body === 'object' && body && 'code' in body)
      return String(body.code);
  }
  return 'INTERNAL_ERROR';
}

const invalid = (code: string, message: string) =>
  new BadRequestException({ code, message });

/**
 * A row as it sells today: a row never priced in the admin uses the built-in prices (and is on
 * sale), as the catalog does. A legacy row without a built-in entry has no price and is off sale.
 */
function effective(row: PlanCatalogRow): PlanCatalogRow {
  if (row.monthlyPriceCents !== null) return row;
  const builtIn = DEFAULT_CATALOG.find((p) => p.slug === row.slug);
  if (!builtIn) return { ...row, sellable: false };
  return {
    ...row,
    monthlyPriceCents: builtIn.monthlyPriceCents,
    annualMonthlyCents: builtIn.annualMonthlyCents,
    sellable: true,
    visibility: builtIn.visibility,
    featured: builtIn.featured,
    sortOrder: builtIn.sortOrder,
  };
}

/** Admin → Planos: prices, sale state and limits of the paid plans. */
@Injectable()
export class PlatformPlansService {
  private readonly logger = new Logger(PlatformPlansService.name);

  constructor(
    private readonly plans: PlanCatalogRepository,
    private readonly catalog: PlanCatalogService,
    private readonly stripe: StripeSetupService,
    private readonly audit: PlatformAdminAuditRepository,
  ) {}

  /** Every paid plan (placeholders left out), in the price list order. */
  async list(
    subscribers: Map<string, PlanSubscribers>,
  ): Promise<PlatformPlan[]> {
    return (await this.plans.list())
      .filter((row) => !NOT_FOR_SALE_SLUGS.has(row.slug))
      .map((row) => this.view(effective(row), subscribers.get(row.slug)))
      .sort(
        (a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug),
      );
  }

  async update(
    actor: PlatformAdminActor,
    slug: string,
    input: PlanEditInput,
    subscribers: Map<string, PlanSubscribers>,
  ): Promise<PlatformPlanSaveResult> {
    let before: PlanCatalogRow | null = null;
    try {
      const row = NOT_FOR_SALE_SLUGS.has(slug)
        ? null
        : await this.plans.find(slug);
      if (!row)
        throw new NotFoundException({
          code: 'PLAN_NOT_FOUND',
          message: `Plan ${slug} not found`,
        });
      before = effective(row);
      const after = this.merge(before, input);
      this.validate(after);
      await this.keepOneOnSale(after);
      const monthlyChanged =
        before.monthlyPriceCents !== after.monthlyPriceCents;
      if (monthlyChanged) after.priceVersion = before.priceVersion + 1;
      // A row priced for the first time stores every catalog field, so it no longer depends on
      // the built-in defaults.
      const changes = this.diff(row, after);
      await this.plans.update(slug, changes);
      await this.catalog.refresh();
      const stripe = await this.syncStripe(before, after);
      const changed = Object.keys(this.diff(before, after));
      await this.record(actor, 'plan_updated', true, {
        slug,
        changed,
        before: this.pick(before, changed),
        after: this.pick(after, changed),
        stripe,
      });
      return { plan: this.view(after, subscribers.get(slug)), stripe };
    } catch (error) {
      await this.record(actor, 'plan_updated', false, {
        slug,
        fields: Object.keys(input).sort(),
        error: errorCode(error),
      });
      throw error;
    }
  }

  async create(
    actor: PlatformAdminActor,
    input: PlanCreateInput,
  ): Promise<PlatformPlanSaveResult> {
    const slug = input.slug;
    try {
      if (!PLAN_SLUG_PATTERN.test(slug) || NOT_FOR_SALE_SLUGS.has(slug))
        throw invalid(
          'PLAN_SLUG_INVALID',
          'Use 2 to 20 lower-case letters, digits or hyphens, starting with a letter',
        );
      const rows = await this.plans.list();
      const row: PlanCatalogRow = this.merge(
        {
          slug,
          name: input.name,
          description: null,
          monthlyPriceCents: input.monthlyPriceCents,
          annualMonthlyCents: input.annualMonthlyCents,
          monthlyCreditAllowance: input.allowance,
          maxActiveCompanies: 999999,
          dailyLimit: null,
          supportTier: 'email',
          active: true,
          sellable: true,
          visibility: 'public',
          featured: false,
          sortOrder: Math.max(0, ...rows.map((r) => r.sortOrder)) + 10,
          priceVersion: 1,
        },
        input,
      );
      this.validate(row);
      if (!(await this.plans.insert(row)))
        throw new ConflictException({
          code: 'PLAN_SLUG_TAKEN',
          message: `A plan named ${slug} already exists`,
        });
      await this.catalog.refresh();
      const stripe: PlatformPlanStripeStatus = row.sellable
        ? await this.stripe.provisionOne(slug)
        : 'not_for_sale';
      await this.record(actor, 'plan_created', true, {
        slug,
        after: this.pick(row, Object.keys(row)),
        stripe,
      });
      return { plan: this.view(row, undefined), stripe };
    } catch (error) {
      await this.record(actor, 'plan_created', false, {
        slug,
        error: errorCode(error),
      });
      throw error;
    }
  }

  private merge(row: PlanCatalogRow, input: PlanEditInput): PlanCatalogRow {
    const next: PlanCatalogRow = { ...row };
    if (input.name !== undefined) next.name = input.name.trim();
    if (input.description !== undefined)
      next.description = input.description.trim() || null;
    if (input.monthlyPriceCents !== undefined)
      next.monthlyPriceCents = input.monthlyPriceCents;
    if (input.annualMonthlyCents !== undefined)
      next.annualMonthlyCents = input.annualMonthlyCents;
    if (input.allowance !== undefined)
      next.monthlyCreditAllowance = input.allowance;
    if (input.maxActiveCompanies !== undefined)
      next.maxActiveCompanies = input.maxActiveCompanies;
    if (input.dailyLimit !== undefined) next.dailyLimit = input.dailyLimit;
    if (input.supportTier !== undefined) next.supportTier = input.supportTier;
    if (input.sellable !== undefined) {
      next.sellable = input.sellable;
      // Back on sale: a plan retired by the old seeder (active = false) comes back too.
      if (input.sellable) next.active = true;
    }
    if (input.visibility !== undefined) next.visibility = input.visibility;
    if (input.featured !== undefined) next.featured = input.featured;
    if (input.sortOrder !== undefined) next.sortOrder = input.sortOrder;
    return next;
  }

  private validate(row: PlanCatalogRow): void {
    if (row.name.length < 2 || row.name.length > 50)
      throw invalid('PLAN_NAME_INVALID', 'The name has 2 to 50 characters');
    if ((row.description ?? '').length > 500)
      throw invalid(
        'PLAN_DESCRIPTION_INVALID',
        'The description has up to 500 characters',
      );
    const priced =
      row.monthlyPriceCents !== null && row.annualMonthlyCents !== null;
    if (row.sellable && !priced)
      throw invalid('PLAN_PRICE_INVALID', 'Set the prices before selling');
    if (priced) {
      const monthly = row.monthlyPriceCents!;
      const annual = row.annualMonthlyCents!;
      if (
        !Number.isInteger(monthly) ||
        !Number.isInteger(annual) ||
        monthly < MIN_PRICE_CENTS ||
        monthly > MAX_PRICE_CENTS ||
        annual < MIN_PRICE_CENTS ||
        annual > monthly
      )
        throw invalid(
          'PLAN_PRICE_INVALID',
          'Prices start at R$ 1,00 and the annual month cannot cost more than the monthly',
        );
    }
    if (
      !Number.isInteger(row.monthlyCreditAllowance) ||
      row.monthlyCreditAllowance < 0 ||
      row.monthlyCreditAllowance > 1_000_000
    )
      throw invalid('PLAN_LIMITS_INVALID', 'Notes per month: 0 to 1,000,000');
    if (
      !Number.isInteger(row.maxActiveCompanies) ||
      row.maxActiveCompanies < 1 ||
      row.maxActiveCompanies > 999999
    )
      throw invalid('PLAN_LIMITS_INVALID', 'Companies: 1 to 999,999');
    if (
      row.dailyLimit !== null &&
      (!Number.isInteger(row.dailyLimit) ||
        row.dailyLimit < 1 ||
        row.dailyLimit > 1_000_000)
    )
      throw invalid('PLAN_LIMITS_INVALID', 'Daily limit: 1 to 1,000,000');
    if (!SUPPORT_TIERS.has(row.supportTier))
      throw invalid('PLAN_LIMITS_INVALID', 'Unknown support tier');
    if (row.visibility !== 'public' && row.visibility !== 'unlisted')
      throw invalid('PLAN_VISIBILITY_INVALID', 'Use public or unlisted');
    if (
      !Number.isInteger(row.sortOrder) ||
      row.sortOrder < 0 ||
      row.sortOrder > 100_000
    )
      throw invalid('PLAN_ORDER_INVALID', 'Order: 0 to 100,000');
  }

  /** The price list never ends up empty: the last listed plan on sale stays. */
  private async keepOneOnSale(after: PlanCatalogRow): Promise<void> {
    if (after.sellable && after.visibility === 'public') return;
    const listed = (await this.plans.list())
      .filter((r) => !NOT_FOR_SALE_SLUGS.has(r.slug))
      .map(effective)
      .filter(
        (r) =>
          r.slug !== after.slug &&
          r.sellable &&
          r.active &&
          r.visibility === 'public',
      );
    if (listed.length === 0)
      throw new ConflictException({
        code: 'PLAN_LAST_ON_SALE',
        message: 'Keep at least one plan on sale on the price list',
      });
  }

  private async syncStripe(
    before: PlanCatalogRow,
    after: PlanCatalogRow,
  ): Promise<PlatformPlanStripeStatus> {
    if (!after.sellable) return 'not_for_sale';
    const mattersToStripe =
      before.monthlyPriceCents !== after.monthlyPriceCents ||
      before.name !== after.name ||
      before.monthlyCreditAllowance !== after.monthlyCreditAllowance ||
      !before.sellable;
    return mattersToStripe ? this.stripe.provisionOne(after.slug) : 'unchanged';
  }

  private diff(from: PlanCatalogRow, to: PlanCatalogRow): PlanCatalogChanges {
    const changes: Record<string, unknown> = {};
    for (const key of Object.keys(to) as Array<keyof PlanCatalogRow>)
      if (key !== 'slug' && from[key] !== to[key]) changes[key] = to[key];
    return changes;
  }

  private pick(row: PlanCatalogRow, keys: string[]): Record<string, unknown> {
    return Object.fromEntries(
      keys
        .filter((k) => k !== 'slug')
        .map((k) => [k, row[k as keyof PlanCatalogRow]]),
    );
  }

  private view(
    row: PlanCatalogRow,
    subscribers: PlanSubscribers | undefined,
  ): PlatformPlan {
    const monthly = row.monthlyPriceCents;
    const annual = row.annualMonthlyCents;
    return {
      slug: row.slug,
      name: row.name,
      description: row.description ?? '',
      monthlyPriceCents: monthly,
      annualMonthlyCents: annual,
      annualDiscountPercent:
        monthly && annual !== null && monthly > 0
          ? Math.max(0, Math.round((1 - annual / monthly) * 100))
          : 0,
      allowance: row.monthlyCreditAllowance,
      maxActiveCompanies: row.maxActiveCompanies,
      dailyLimit: row.dailyLimit,
      supportTier: SUPPORT_TIERS.has(row.supportTier)
        ? (row.supportTier as PlatformPlan['supportTier'])
        : 'community',
      sellable: row.sellable && row.active && monthly !== null,
      visibility: row.visibility === 'unlisted' ? 'unlisted' : 'public',
      featured: row.featured,
      sortOrder: row.sortOrder,
      priceVersion: row.priceVersion,
      subscribers: subscribers ?? NO_SUBSCRIBERS,
    };
  }

  private async record(
    actor: PlatformAdminActor,
    action: 'plan_created' | 'plan_updated',
    success: boolean,
    payload: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.audit.insert({
        actorUserId: actor.authUserId,
        actorEmail: actor.email,
        action,
        payload,
        success,
        ipHash: actor.ipHash,
      });
    } catch (auditError) {
      // The plan already changed (or the change failed): a lost audit row must not mask that.
      this.logger.error({
        event: 'platform_admin_plan_catalog_audit_lost',
        actor: actor.email,
        action,
        payload,
        auditError:
          auditError instanceof Error ? auditError.message : String(auditError),
      });
    }
  }
}
