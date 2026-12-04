import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  COUPON_CODE_PATTERN,
  normalizeCouponCode,
  type Coupon,
} from '@/modules/coupons/domain/coupon';
import {
  CouponRepository,
  type CouponChanges,
  type CouponWithUse,
} from '@/modules/coupons/domain/coupon.repository';
import { catalogPlan } from '@/modules/plans/domain/plan-catalog';
import { PlatformAdminAuditRepository } from '../infra/platform-admin-audit.repository';
import type { PlatformCoupon } from '../platform-admin.contract';
import type { PlatformAdminActor } from '../platform-admin.guard';

export type CouponEditInput = {
  description?: string | null;
  planSlugs?: string[];
  cycles?: Coupon['cycles'];
  maxRedemptions?: number | null;
  expiresAt?: string | null;
  active?: boolean;
};

export type CouponCreateInput = CouponEditInput & {
  code: string;
  percentOff?: number | null;
  amountOffCents?: number | null;
};

const invalid = (code: string, message: string) =>
  new BadRequestException({ code, message });

function errorCode(error: unknown): string {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (typeof body === 'object' && body && 'code' in body)
      return String(body.code);
  }
  return 'INTERNAL_ERROR';
}

export const toPlatformCoupon = (c: CouponWithUse): PlatformCoupon => ({
  id: c.id,
  code: c.code,
  description: c.description,
  percentOff: c.percentOff,
  amountOffCents: c.amountOffCents,
  planSlugs: c.planSlugs,
  cycles: c.cycles,
  maxRedemptions: c.maxRedemptions,
  expiresAt: c.expiresAt?.toISOString() ?? null,
  active: c.active,
  redemptions: c.redemptions,
  createdAt: c.createdAt.toISOString(),
});

/**
 * Admin → Cupons. The discount itself (percent or amount) never changes after creation, so every
 * use recorded so far keeps meaning what it meant: to change it, switch the coupon off and make a
 * new one.
 */
@Injectable()
export class PlatformCouponsService {
  private readonly logger = new Logger(PlatformCouponsService.name);

  constructor(
    private readonly coupons: CouponRepository,
    private readonly audit: PlatformAdminAuditRepository,
  ) {}

  async list(): Promise<PlatformCoupon[]> {
    return (await this.coupons.list()).map(toPlatformCoupon);
  }

  async create(
    actor: PlatformAdminActor,
    input: CouponCreateInput,
  ): Promise<PlatformCoupon> {
    const code = normalizeCouponCode(input.code ?? '');
    try {
      if (!COUPON_CODE_PATTERN.test(code))
        throw invalid(
          'COUPON_INVALID',
          'Use 3 to 30 letters, digits, hyphens or underscores',
        );
      const percentOff = input.percentOff ?? null;
      const amountOffCents = input.amountOffCents ?? null;
      if ((percentOff === null) === (amountOffCents === null))
        throw invalid(
          'COUPON_INVALID',
          'Give either a percentage or a fixed amount',
        );
      if (
        percentOff !== null &&
        (!Number.isInteger(percentOff) || percentOff < 1 || percentOff > 90)
      )
        throw invalid('COUPON_INVALID', 'The percentage goes from 1 to 90');
      if (
        amountOffCents !== null &&
        (!Number.isInteger(amountOffCents) || amountOffCents < 1)
      )
        throw invalid('COUPON_INVALID', 'The amount must be positive');
      const coupon: Coupon = {
        id: randomUUID(),
        code,
        percentOff,
        amountOffCents,
        createdAt: new Date(),
        description: null,
        planSlugs: [],
        cycles: 'any',
        maxRedemptions: null,
        expiresAt: null,
        active: true,
        ...this.changes(input),
      };
      if (!(await this.coupons.insert(coupon)))
        throw new ConflictException({
          code: 'COUPON_CODE_TAKEN',
          message: `Coupon ${code} already exists`,
        });
      await this.record(actor, 'coupon_created', true, {
        code,
        percentOff,
        amountOffCents,
        planSlugs: coupon.planSlugs,
        cycles: coupon.cycles,
        maxRedemptions: coupon.maxRedemptions,
        expiresAt: coupon.expiresAt?.toISOString() ?? null,
      });
      return toPlatformCoupon({ ...coupon, redemptions: 0 });
    } catch (error) {
      await this.record(actor, 'coupon_created', false, {
        code,
        error: errorCode(error),
      });
      throw error;
    }
  }

  async update(
    actor: PlatformAdminActor,
    id: string,
    input: CouponEditInput,
  ): Promise<PlatformCoupon> {
    let code: string | null = null;
    try {
      const before = await this.coupons.findById(id);
      if (!before)
        throw new NotFoundException({
          code: 'COUPON_NOT_FOUND',
          message: 'Coupon not found',
        });
      code = before.code;
      const changes = this.changes(input);
      await this.coupons.update(id, changes);
      const after = { ...before, ...changes };
      await this.record(actor, 'coupon_updated', true, {
        code,
        changed: Object.keys(changes).sort(),
        active: after.active,
      });
      return toPlatformCoupon(after);
    } catch (error) {
      await this.record(actor, 'coupon_updated', false, {
        id,
        code,
        error: errorCode(error),
      });
      throw error;
    }
  }

  /** Checked, normalized changes; omitted fields stay as they are. */
  private changes(input: CouponEditInput): CouponChanges {
    const changes: CouponChanges = {};
    if (input.description !== undefined)
      changes.description = input.description?.trim() || null;
    if (input.planSlugs !== undefined) {
      const slugs = [...new Set(input.planSlugs)];
      const unknown = slugs.filter((s) => !catalogPlan(s));
      if (unknown.length > 0)
        throw invalid('COUPON_INVALID', `Unknown plan: ${unknown.join(', ')}`);
      changes.planSlugs = slugs;
    }
    if (input.cycles !== undefined) changes.cycles = input.cycles;
    if (input.maxRedemptions !== undefined)
      changes.maxRedemptions = input.maxRedemptions;
    if (input.expiresAt !== undefined) {
      const at = input.expiresAt === null ? null : new Date(input.expiresAt);
      if (at && Number.isNaN(at.getTime()))
        throw invalid('COUPON_INVALID', 'Invalid expiry date');
      changes.expiresAt = at;
    }
    if (input.active !== undefined) changes.active = input.active;
    return changes;
  }

  private async record(
    actor: PlatformAdminActor,
    action: 'coupon_created' | 'coupon_updated',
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
      // The coupon already changed (or the change failed): a lost audit row must not mask that.
      this.logger.error({
        event: 'platform_admin_coupon_audit_lost',
        actor: actor.email,
        action,
        payload,
        auditError:
          auditError instanceof Error ? auditError.message : String(auditError),
      });
    }
  }
}
