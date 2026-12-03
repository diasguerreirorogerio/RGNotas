import { HttpException } from '@nestjs/common';
import { getDatabaseScope } from '@/infra/persistence/typeorm/tenant-context.storage';
import type { PlatformAuditInput } from '../infra/platform-admin-audit.repository';
import { PlatformPlanGrantService } from './platform-plan-grant.service';

const TENANT = '11111111-1111-4111-8111-111111111111';
const DAY = 86_400_000;
const actor = {
  authUserId: '33333333-3333-4333-8333-333333333333',
  email: 'admin@example.com',
  ipHash: 'hash',
};

type Billing = {
  stripeStatus: string | null;
  paidUntil: Date | null;
  complimentarySince: Date | null;
  complimentaryUntil: Date | null;
  pendingPlanSlug?: string | null;
  cancelAtPeriodEnd?: boolean;
};

function build(
  opts: {
    tenantExists?: boolean;
    plan?: string;
    billing?: Partial<Billing>;
  } = {},
) {
  const state = {
    plan: opts.plan ?? 'free',
    billing: {
      stripeStatus: null,
      paidUntil: null,
      complimentarySince: null,
      complimentaryUntil: null,
      ...opts.billing,
    },
    scopes: [] as (string | undefined)[],
  };
  const billing = {
    locked: jest.fn(async (_t: string, work: () => Promise<unknown>) => {
      state.scopes.push(getDatabaseScope()?.tenantId);
      return work();
    }),
    plan: jest.fn(async (slug: string) =>
      ['free', 'solo', 'equipe', 'empresa', 'escala', 'volume'].includes(slug)
        ? { id: `plan-${slug}`, slug, active: slug !== 'volume' }
        : null,
    ),
    current: jest.fn(async () => ({
      plan: { id: `plan-${state.plan}`, slug: state.plan },
      billing: state.billing,
    })),
    setPlan: jest.fn(async (_t: string, planId: string) => {
      state.plan = planId.replace('plan-', '');
    }),
    saveBilling: jest.fn(async (_t: string, patch: Partial<Billing>) => {
      state.billing = { ...state.billing, ...patch };
    }),
  };
  const audit = {
    insert: jest.fn(async (_row: PlatformAuditInput) => ({}) as never),
  };
  const tenants = {
    findById: jest.fn(async () =>
      opts.tenantExists === false ? null : { id: TENANT },
    ),
  };
  const accountAudit = { record: jest.fn(async () => undefined) };
  const service = new PlatformPlanGrantService(
    audit as never,
    billing as never,
    tenants as never,
    accountAudit,
  );
  return { service, state, billing, audit, accountAudit };
}

const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code: string }).code;

describe('PlatformPlanGrantService', () => {
  it('puts the account on the paid plan without a charge, on the target tenant scope', async () => {
    const f = build();
    const until = new Date(Date.now() + 30 * DAY);
    const result = await f.service.grant(actor, TENANT, {
      planSlug: 'empresa',
      reason: 'conta do dono',
      until,
    });
    expect(result).toEqual({
      tenantId: TENANT,
      plan: 'empresa',
      until: until.toISOString(),
      complimentary: true,
    });
    expect(f.state.plan).toBe('empresa');
    expect(f.state.billing.complimentarySince).toBeInstanceOf(Date);
    expect(f.state.billing.complimentaryUntil).toEqual(until);
    expect(f.state.billing.pendingPlanSlug).toBeNull();
    expect(f.state.scopes).toEqual([TENANT]);
  });

  it('records the reason only in the platform audit, and the plan change in the account history', async () => {
    const f = build();
    await f.service.grant(actor, TENANT, {
      planSlug: 'equipe',
      reason: 'parceiro contador',
      until: null,
    });
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'plan_grant',
        reason: 'parceiro contador',
        success: true,
        targetTenantId: TENANT,
        payload: { plan: 'equipe', until: null, from: 'free' },
      }),
    );
    expect(f.accountAudit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'billing.plan_changed',
        metadata: { from: 'free', to: 'equipe' },
        actor: { type: 'system', id: null },
      }),
    );
    expect(JSON.stringify(f.accountAudit.record.mock.calls)).not.toContain(
      'parceiro',
    );
  });

  it.each([
    ['free', 'PLAN_INVALID'],
    ['self-hosted', 'PLAN_INVALID'],
    ['volume', 'PLAN_INVALID'],
  ])('refuses the plan %s', async (planSlug, code) => {
    const f = build();
    const error = await f.service
      .grant(actor, TENANT, { planSlug, reason: 'motivo', until: null })
      .catch((e: unknown) => e);
    expect(codeOf(error)).toBe(code);
    expect(f.billing.setPlan).not.toHaveBeenCalled();
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'plan_grant', success: false }),
    );
  });

  it('refuses an end date in the past', async () => {
    const f = build();
    const error = await f.service
      .grant(actor, TENANT, {
        planSlug: 'solo',
        reason: 'motivo',
        until: new Date(Date.now() - DAY),
      })
      .catch((e: unknown) => e);
    expect(codeOf(error)).toBe('PLAN_GRANT_UNTIL_INVALID');
  });

  it('refuses an account that still pays a Stripe subscription', async () => {
    const f = build({
      plan: 'solo',
      billing: {
        stripeStatus: 'active',
        paidUntil: new Date(Date.now() + 10 * DAY),
      },
    });
    const error = await f.service
      .grant(actor, TENANT, {
        planSlug: 'escala',
        reason: 'motivo',
        until: null,
      })
      .catch((e: unknown) => e);
    expect(codeOf(error)).toBe('SUBSCRIPTION_ACTIVE');
    expect(f.state.plan).toBe('solo');
  });

  it('answers 404 for an unknown account', async () => {
    const f = build({ tenantExists: false });
    const error = await f.service
      .grant(actor, TENANT, { planSlug: 'solo', reason: 'motivo', until: null })
      .catch((e: unknown) => e);
    expect(codeOf(error)).toBe('RESOURCE_NOT_FOUND');
  });

  it('can change a granted plan to another one', async () => {
    const f = build({
      plan: 'solo',
      billing: { complimentarySince: new Date(Date.now() - DAY) },
    });
    await f.service.grant(actor, TENANT, {
      planSlug: 'escala',
      reason: 'mais notas',
      until: null,
    });
    expect(f.state.plan).toBe('escala');
  });

  it('revoke takes the account back to Free and clears the grant', async () => {
    const f = build({
      plan: 'empresa',
      billing: { complimentarySince: new Date(Date.now() - DAY) },
    });
    const result = await f.service.revoke(actor, TENANT, {
      reason: 'parceria encerrada',
    });
    expect(result.plan).toBe('free');
    expect(f.state.plan).toBe('free');
    expect(f.state.billing.complimentarySince).toBeNull();
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'plan_grant_revoked',
        success: true,
        reason: 'parceria encerrada',
      }),
    );
  });

  it('extend pushes the end date and keeps the plan', async () => {
    const until = new Date(Date.now() + 3 * DAY);
    const f = build({
      plan: 'empresa',
      billing: {
        complimentarySince: new Date(Date.now() - DAY),
        complimentaryUntil: until,
      },
    });
    const result = await f.service.extend(actor, TENANT, {
      reason: 'renovação da parceria',
      days: 30,
    });
    expect(f.state.billing.complimentaryUntil).toEqual(
      new Date(until.getTime() + 30 * DAY),
    );
    expect(result).toMatchObject({ plan: 'empresa', complimentary: true });
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'plan_grant_extended',
        success: true,
        reason: 'renovação da parceria',
      }),
    );
  });

  it('extend counts from today when the grant already ended', async () => {
    const f = build({
      plan: 'solo',
      billing: {
        complimentarySince: new Date(Date.now() - 40 * DAY),
        complimentaryUntil: new Date(Date.now() - 5 * DAY),
      },
    });
    await f.service.extend(actor, TENANT, { reason: 'mais um mês', days: 30 });
    const end = f.state.billing.complimentaryUntil!.getTime();
    expect(end).toBeGreaterThan(Date.now() + 29 * DAY);
    expect(end).toBeLessThanOrEqual(Date.now() + 30 * DAY);
  });

  it('extend refuses an account without a granted plan', async () => {
    const f = build({ plan: 'solo' });
    const error = await f.service
      .extend(actor, TENANT, { reason: 'motivo', days: 30 })
      .catch((e: unknown) => e);
    expect(codeOf(error)).toBe('PLAN_GRANT_NOT_FOUND');
  });

  it('revoke refuses an account without a granted plan', async () => {
    const f = build({ plan: 'solo' });
    const error = await f.service
      .revoke(actor, TENANT, { reason: 'motivo' })
      .catch((e: unknown) => e);
    expect(codeOf(error)).toBe('PLAN_GRANT_NOT_FOUND');
    expect(f.state.plan).toBe('solo');
  });

  it('a lost audit row does not turn a done grant into an error', async () => {
    const f = build();
    f.audit.insert.mockRejectedValueOnce(new Error('db down'));
    await expect(
      f.service.grant(actor, TENANT, {
        planSlug: 'solo',
        reason: 'motivo',
        until: null,
      }),
    ).resolves.toMatchObject({ plan: 'solo' });
  });
});
