/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { EmailService } from '@/modules/email/application/email.service';
import {
  bootPlatformAdminApp,
  ORIGIN,
  type PlatformAdminHttp,
} from '../../../test/support/platform-admin-http';

const databaseUrl = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  databaseUrl &&
  (!['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname) ||
    !new URL(databaseUrl).pathname.endsWith('_test'))
)
  throw new Error('Platform admin HTTP spec requires a local _test database');
const describeReal = databaseUrl ? describe : describe.skip;

jest.setTimeout(120_000);

describeReal(
  'Platform admin over real HTTP (AppModule, restricted runtime role, cloud)',
  () => {
    let ctx: PlatformAdminHttp;
    const http = () => request(ctx.app.getHttpServer());

    /** Every /v1/platform route with the verb it answers to. */
    const routes: Array<{
      method: 'get' | 'post' | 'put';
      path: () => string;
      body?: object;
    }> = [
      { method: 'get', path: () => '/v1/platform/overview' },
      { method: 'get', path: () => '/v1/platform/users' },
      {
        method: 'get',
        path: () => `/v1/platform/users/${ctx.member.userId}`,
      },
      { method: 'get', path: () => '/v1/platform/attention' },
      { method: 'get', path: () => '/v1/platform/audit' },
      { method: 'get', path: () => '/v1/platform/plans' },
      { method: 'get', path: () => '/v1/platform/coupons' },
      {
        method: 'post',
        path: () => `/v1/platform/tenants/${ctx.member.tenantId}/credit-grants`,
      },
      {
        method: 'post',
        path: () => `/v1/platform/users/${ctx.member.userId}/impersonate`,
      },
      {
        method: 'post',
        path: () => `/v1/platform/users/${ctx.member.userId}/delete`,
      },
    ];
    const call = (
      route: (typeof routes)[number],
      headers: Record<string, string>,
    ) => {
      const req = http()[route.method](route.path()).set(headers);
      if (route.method === 'get') return req;
      return req
        .set('Idempotency-Key', randomUUID())
        .send(route.body ?? { amount: 5, reason: 'cortesia de teste' });
    };
    const cookieHeaders = (who: { cookie: string; csrf?: string }) => ({
      Cookie: who.cookie,
      Origin: ORIGIN,
      ...(who.csrf ? { 'X-CSRF-Token': who.csrf } : {}),
    });
    const auditCount = async (where: string, params: unknown[]) => {
      const rows: Array<{ n: string }> = await ctx.owner.query(
        `SELECT count(*)::text AS n FROM ${ctx.table('platform_admin_audit_events')} WHERE ${where}`,
        params,
      );
      return Number(rows[0].n);
    };

    beforeAll(async () => {
      ctx = await bootPlatformAdminApp(databaseUrl!, 'cloud');
    }, 120_000);

    afterAll(async () => {
      await ctx?.close();
    }, 30_000);

    it('sem sessão: 401 em toda rota /v1/platform', async () => {
      for (const route of routes) {
        const res = await call(route, { Origin: ORIGIN });
        expect([route.path(), res.status]).toEqual([route.path(), 401]);
      }
    });

    it('usuário comum com cookie: 404 RESOURCE_NOT_FOUND em toda rota', async () => {
      for (const route of routes) {
        const res = await call(route, cookieHeaders(ctx.member));
        expect([route.path(), res.status]).toEqual([route.path(), 404]);
        expect(res.body).toMatchObject({
          statusCode: 404,
          code: 'ERROR_RESOURCE_NOT_FOUND',
        });
      }
    });

    it('e-mail da lista mas não verificado: 404', async () => {
      for (const route of routes) {
        const res = await call(route, cookieHeaders(ctx.unverifiedAdmin));
        expect([route.path(), res.status]).toEqual([route.path(), 404]);
      }
    });

    it('chave de API do admin: 404 em toda rota (nunca 403 nem 200)', async () => {
      for (const route of routes) {
        const res = await call(route, { 'x-api-key': ctx.apiKey });
        expect([route.path(), res.status]).toEqual([route.path(), 404]);
      }
    });

    it('token MCP do admin: nunca chega ao admin (401, igual a qualquer rota fora do /mcp)', async () => {
      // Bearer tokens only authenticate /v1/mcp; on any other route the global
      // guard answers 401 before the admin guard, exactly as for /v1/companies.
      const bearer = { Authorization: `Bearer ${ctx.mcpToken}` };
      const baseline = await http().get('/v1/companies').set(bearer);
      expect(baseline.status).toBe(401);
      for (const route of routes) {
        const res = await call(route, bearer);
        expect([route.path(), res.status]).toEqual([
          route.path(),
          baseline.status,
        ]);
      }
    });

    it('nada disso gravou auditoria', async () => {
      expect(await auditCount('true', [])).toBe(0);
    });

    it('admin: leituras respondem 200 com o papel restrito de runtime (tabelas sempre qualificadas)', async () => {
      for (const route of routes.filter((r) => r.method === 'get')) {
        const res = await call(route, cookieHeaders(ctx.admin));
        expect([route.path(), res.status]).toEqual([route.path(), 200]);
      }
      const overview = await http()
        .get('/v1/platform/overview')
        .set(cookieHeaders(ctx.admin))
        .expect(200);
      expect(overview.body.data.users.total).toBeGreaterThanOrEqual(3);
    });

    it('GET /users/:id grava um user_viewed por carregamento, antes de devolver', async () => {
      const before = await auditCount(
        `action='user_viewed' AND target_user_id=$1`,
        [ctx.member.userId],
      );
      const res = await http()
        .get(`/v1/platform/users/${ctx.member.userId}`)
        .set(cookieHeaders(ctx.admin))
        .expect(200);
      expect(res.body.data.user.id).toBe(ctx.member.userId);
      expect(
        await auditCount(`action='user_viewed' AND target_user_id=$1`, [
          ctx.member.userId,
        ]),
      ).toBe(before + 1);
      await http()
        .get(`/v1/platform/users/${ctx.member.userId}`)
        .set(cookieHeaders(ctx.admin))
        .expect(200);
      expect(
        await auditCount(`action='user_viewed' AND target_user_id=$1`, [
          ctx.member.userId,
        ]),
      ).toBe(before + 2);
    });

    it('usuário inexistente ou id inválido: 404', async () => {
      await http()
        .get(`/v1/platform/users/${randomUUID()}`)
        .set(cookieHeaders(ctx.admin))
        .expect(404);
      await http()
        .get('/v1/platform/users/not-a-uuid')
        .set(cookieHeaders(ctx.admin))
        .expect(404);
    });

    it('concessão: 200, crédito bonus e auditoria juntos; repetir devolve o original; motivo não vaza em /credits/history', async () => {
      const key = randomUUID();
      const grant = () =>
        http()
          .post(`/v1/platform/tenants/${ctx.member.tenantId}/credit-grants`)
          .set(cookieHeaders(ctx.admin))
          .set('Idempotency-Key', key)
          .send({ amount: 7, reason: 'cortesia de teste' });
      const first = await grant().expect(200);
      expect(first.body.data).toMatchObject({
        tenantId: ctx.member.tenantId,
        amount: 7,
        balance: 7,
        replayed: false,
      });
      const again = await grant().expect(200);
      expect(again.body.data).toMatchObject({ balance: 7, replayed: true });

      const bonus: Array<{ n: string }> = await ctx.owner.query(
        `SELECT count(*)::text AS n FROM ${ctx.table('credit_transactions')} WHERE tenant_id=$1 AND type='bonus'`,
        [ctx.member.tenantId],
      );
      expect(Number(bonus[0].n)).toBe(1);
      expect(
        await auditCount(`action='credit_grant' AND success=true`, []),
      ).toBe(1);

      const history = await http()
        .get('/v1/credits/history')
        .set(cookieHeaders(ctx.member))
        .expect(200);
      const text = JSON.stringify(history.body);
      expect(text).not.toContain('cortesia de teste');
      expect(text).not.toContain('example.com');
    });

    it('concessão sem Idempotency-Key ou com corpo inválido não grava crédito', async () => {
      await http()
        .post(`/v1/platform/tenants/${ctx.member.tenantId}/credit-grants`)
        .set(cookieHeaders(ctx.admin))
        .send({ amount: 5, reason: 'cortesia de teste' })
        .expect(400);
      await http()
        .post(`/v1/platform/tenants/${ctx.member.tenantId}/credit-grants`)
        .set(cookieHeaders(ctx.admin))
        .set('Idempotency-Key', randomUUID())
        .send({ amount: 501, reason: 'cortesia de teste' })
        .expect(400);
    });

    it('planos: lista com assinantes, preço novo vale para a lista pública, auditoria guarda antes e depois', async () => {
      const list = await http()
        .get('/v1/platform/plans')
        .set(cookieHeaders(ctx.admin))
        .expect(200);
      const slugs = (list.body.data as Array<{ slug: string }>).map(
        (p) => p.slug,
      );
      expect(slugs).toEqual(['solo', 'equipe', 'empresa', 'escala']);
      const saved = await http()
        .put('/v1/platform/plans/solo')
        .set(cookieHeaders(ctx.admin))
        .send({ monthlyPriceCents: 6990, annualMonthlyCents: 4890 })
        .expect(200);
      expect(saved.body.data).toMatchObject({
        plan: { slug: 'solo', monthlyPriceCents: 6990, priceVersion: 2 },
      });
      // The test key reaches no Stripe account: the save still succeeds and says so.
      expect(['not_configured', 'failed']).toContain(saved.body.data.stripe);
      const quote = await http().get('/v1/plans/solo').expect(200);
      expect(quote.body.data.basePriceCents).toBe(6990);
      const row: Array<{ monthly_price_cents: number }> = await ctx.owner.query(
        `SELECT monthly_price_cents FROM ${ctx.table('plans')} WHERE slug='solo'`,
      );
      expect(row[0].monthly_price_cents).toBe(6990);
      expect(
        await auditCount(
          `action='plan_updated' AND success=true AND payload->'before'->>'monthlyPriceCents'='5990'`,
          [],
        ),
      ).toBe(1);

      await http()
        .post('/v1/platform/plans')
        .set(cookieHeaders(ctx.admin))
        .send({
          slug: 'contador',
          name: 'Contador',
          monthlyPriceCents: 19990,
          annualMonthlyCents: 14990,
          allowance: 500,
          visibility: 'unlisted',
        })
        .expect(201);
      const publicList = await http().get('/v1/plans').expect(200);
      expect(
        (publicList.body.data as Array<{ slug: string }>).map((p) => p.slug),
      ).not.toContain('contador');
      await http().get('/v1/plans/contador').expect(200);

      await http()
        .put('/v1/platform/plans/free')
        .set(cookieHeaders(ctx.admin))
        .send({ name: 'Grátis' })
        .expect(404);
      await http()
        .put('/v1/platform/plans/equipe')
        .set(cookieHeaders(ctx.member))
        .send({ name: 'Invasor' })
        .expect(404);
    });

    it('cupons: o admin cria, o cliente confere antes de pagar, uso e desativação valem na hora', async () => {
      const created = await http()
        .post('/v1/platform/coupons')
        .set(cookieHeaders(ctx.admin))
        .send({ code: 'bemvindo10', percentOff: 10, planSlugs: ['solo'] })
        .expect(201);
      expect(created.body.data).toMatchObject({
        code: 'BEMVINDO10',
        percentOff: 10,
        planSlugs: ['solo'],
        cycles: 'any',
        active: true,
        redemptions: 0,
      });
      const id = created.body.data.id as string;
      const taken = await http()
        .post('/v1/platform/coupons')
        .set(cookieHeaders(ctx.admin))
        .send({ code: 'BEMVINDO10', amountOffCents: 500 })
        .expect(409);
      expect(taken.body.code).toBe('ERROR_COUPON_CODE_TAKEN');
      await http()
        .post('/v1/platform/coupons')
        .set(cookieHeaders(ctx.admin))
        .send({ code: 'DOIS', percentOff: 10, amountOffCents: 500 })
        .expect(400);
      const list = await http()
        .get('/v1/platform/coupons')
        .set(cookieHeaders(ctx.admin))
        .expect(200);
      expect(
        (list.body.data as Array<{ code: string }>).map((c) => c.code),
      ).toContain('BEMVINDO10');

      const preview = (query: string) =>
        http()
          .get(`/v1/billing/coupons/bemvindo10?${query}`)
          .set(cookieHeaders(ctx.member));
      const ok = await preview('plan_slug=solo&cycle=annual&method=pix').expect(
        200,
      );
      expect(ok.body.data).toMatchObject({ code: 'BEMVINDO10' });
      expect(ok.body.data.discountCents).toBe(
        Math.round(ok.body.data.priceCents * 0.1),
      );
      expect(ok.body.data.totalCents).toBe(
        ok.body.data.priceCents - ok.body.data.discountCents,
      );
      expect(
        (await preview('plan_slug=solo&cycle=monthly&method=card').expect(422))
          .body.code,
      ).toBe('ERROR_COUPON_METHOD_UNSUPPORTED');
      expect(
        (await preview('plan_slug=equipe&cycle=annual&method=pix').expect(422))
          .body.code,
      ).toBe('ERROR_COUPON_NOT_FOR_PLAN');

      // A use recorded for this account (as the payment confirmation does) blocks a second one.
      await ctx.owner.query(
        `INSERT INTO ${ctx.table('coupon_redemptions')} (id, coupon_id, tenant_id, discount_cents) VALUES ($1, $2, $3, 100)`,
        [randomUUID(), id, ctx.member.tenantId],
      );
      expect(
        (await preview('plan_slug=solo&cycle=annual&method=pix').expect(422))
          .body.code,
      ).toBe('ERROR_COUPON_ALREADY_USED');

      const off = await http()
        .put(`/v1/platform/coupons/${id}`)
        .set(cookieHeaders(ctx.admin))
        .send({ active: false })
        .expect(200);
      expect(off.body.data).toMatchObject({ active: false, redemptions: 1 });
      expect(
        (await preview('plan_slug=solo&cycle=annual&method=pix').expect(404))
          .body.code,
      ).toBe('ERROR_COUPON_NOT_FOUND');
      expect(
        await auditCount(
          `action IN ('coupon_created', 'coupon_updated') AND success=true`,
          [],
        ),
      ).toBe(2);
      await http()
        .post('/v1/platform/coupons')
        .set(cookieHeaders(ctx.member))
        .send({ code: 'INVASOR', percentOff: 90 })
        .expect(404);
    });

    it('modo da instalação: o admin salva, o processo vê que precisa reiniciar, e a auditoria guarda de e para', async () => {
      const saved = await http()
        .put('/v1/platform/payment-settings/deployment-mode')
        .set(cookieHeaders(ctx.admin))
        .send({ mode: 'self_hosted' })
        .expect(200);
      expect(saved.body.data).toMatchObject({
        deploymentMode: 'cloud',
        deploymentModeSaved: 'self_hosted',
        deploymentModeRestarting: true,
      });
      const row: Array<{ deployment_mode: string }> = await ctx.owner.query(
        `SELECT deployment_mode FROM ${ctx.table('platform_payment_settings')} WHERE id = 1`,
      );
      expect(row[0].deployment_mode).toBe('self_hosted');
      await http()
        .put('/v1/platform/payment-settings/deployment-mode')
        .set(cookieHeaders(ctx.admin))
        .send({ mode: 'outro' })
        .expect(400);
      await http()
        .put('/v1/platform/payment-settings/deployment-mode')
        .set(cookieHeaders(ctx.member))
        .send({ mode: 'cloud' })
        .expect(404);
      const back = await http()
        .put('/v1/platform/payment-settings/deployment-mode')
        .set(cookieHeaders(ctx.admin))
        .send({ mode: 'cloud' })
        .expect(200);
      expect(back.body.data.deploymentModeRestarting).toBe(false);
      expect(
        await auditCount(
          `action='deployment_mode_changed' AND success=true AND payload->>'to'='self_hosted'`,
          [],
        ),
      ).toBe(1);
    });

    it('suspender: a conta para de usar a API (só a sessão responde), aparece no filtro, ganha anotação e volta ao reativar', async () => {
      const tenant = ctx.member.tenantId;
      await http()
        .post(`/v1/platform/tenants/${tenant}/suspend`)
        .set(cookieHeaders(ctx.member))
        .send({ reason: 'tentativa do próprio membro' })
        .expect(404);
      await http()
        .post(`/v1/platform/tenants/${tenant}/suspend`)
        .set(cookieHeaders(ctx.admin))
        .send({ reason: 'ok' })
        .expect(400);
      const suspended = await http()
        .post(`/v1/platform/tenants/${tenant}/suspend`)
        .set(cookieHeaders(ctx.admin))
        .send({ reason: 'pagamento contestado' })
        .expect(200);
      expect(suspended.body.data.reason).toBe('pagamento contestado');

      const blocked = await http()
        .get('/v1/companies')
        .set(cookieHeaders(ctx.member))
        .expect(403);
      expect(blocked.body.code).toBe('ERROR_ACCOUNT_SUSPENDED');
      await http()
        .get('/v1/auth/session')
        .set(cookieHeaders(ctx.member))
        .expect(200);

      const list = await http()
        .get('/v1/platform/users?filter=suspended')
        .set(cookieHeaders(ctx.admin))
        .expect(200);
      const rows = list.body.data as Array<{ id: string; suspended: boolean }>;
      expect(rows.map((r) => r.id)).toEqual([ctx.member.userId]);
      expect(rows[0].suspended).toBe(true);
      await http()
        .get('/v1/platform/users?filter=outro')
        .set(cookieHeaders(ctx.admin))
        .expect(400);

      await http()
        .post(`/v1/platform/tenants/${tenant}/notes`)
        .set(cookieHeaders(ctx.admin))
        .send({ body: '  Falou comigo no WhatsApp em 02/12  ' })
        .expect(201);
      await http()
        .post(`/v1/platform/tenants/${randomUUID()}/notes`)
        .set(cookieHeaders(ctx.admin))
        .send({ body: 'conta que não existe' })
        .expect(404);
      const detail = await http()
        .get(`/v1/platform/users/${ctx.member.userId}`)
        .set(cookieHeaders(ctx.admin))
        .expect(200);
      const own = (
        detail.body.data.workspaces as Array<{
          tenantId: string;
          suspension: { reason: string } | null;
          notes: Array<{ body: string; authorEmail: string }>;
        }>
      ).find((w) => w.tenantId === tenant)!;
      expect(own.suspension?.reason).toBe('pagamento contestado');
      expect(own.notes).toEqual([
        expect.objectContaining({ body: 'Falou comigo no WhatsApp em 02/12' }),
      ]);

      await http()
        .post(`/v1/platform/tenants/${tenant}/reactivate`)
        .set(cookieHeaders(ctx.admin))
        .send({ reason: 'pagamento regularizado' })
        .expect(200);
      await http()
        .get('/v1/companies')
        .set(cookieHeaders(ctx.member))
        .expect(200);
      expect(
        await auditCount(
          `action IN ('account_suspended','account_reactivated','account_note') AND success`,
          [],
        ),
      ).toBe(3);
    });

    it('comunicação: aviso no painel, manutenção bloqueia o cliente (não o admin) e e-mail para um grupo confere o número', async () => {
      await http()
        .put('/v1/platform/communication')
        .set(cookieHeaders(ctx.member))
        .send({ maintenance: { enabled: true, message: null } })
        .expect(404);
      await http()
        .put('/v1/platform/communication')
        .set(cookieHeaders(ctx.admin))
        .send({ banner: { message: 'x', level: 'urgente', until: null } })
        .expect(400);

      const saved = await http()
        .put('/v1/platform/communication')
        .set(cookieHeaders(ctx.admin))
        .send({
          banner: {
            message: '  Manutenção no domingo às 22h  ',
            level: 'warning',
            until: null,
          },
        })
        .expect(200);
      expect(saved.body.data.banner).toEqual({
        message: 'Manutenção no domingo às 22h',
        level: 'warning',
        until: null,
      });
      const status = await http().get('/v1/status').expect(200);
      expect(status.body).toEqual({
        banner: { message: 'Manutenção no domingo às 22h', level: 'warning' },
        maintenance: { enabled: false, message: null },
      });

      await http()
        .put('/v1/platform/communication')
        .set(cookieHeaders(ctx.admin))
        .send({
          maintenance: { enabled: true, message: 'Voltamos às 23h.' },
        })
        .expect(200);
      const blocked = await http()
        .get('/v1/companies')
        .set(cookieHeaders(ctx.member))
        .expect(503);
      expect(blocked.body.code).toBe('ERROR_MAINTENANCE');
      await http()
        .get('/v1/auth/session')
        .set(cookieHeaders(ctx.member))
        .expect(200);
      await http()
        .get('/v1/companies')
        .set(cookieHeaders(ctx.admin))
        .expect(200);
      expect(
        (await http().get('/v1/status').expect(200)).body.maintenance,
      ).toEqual({
        enabled: true,
        message: 'Voltamos às 23h.',
      });
      await http()
        .put('/v1/platform/communication')
        .set(cookieHeaders(ctx.admin))
        .send({
          banner: { message: '', level: 'info', until: null },
          maintenance: { enabled: false, message: null },
        })
        .expect(200);
      await http()
        .get('/v1/companies')
        .set(cookieHeaders(ctx.member))
        .expect(200);
      expect(
        (await http().get('/v1/status').expect(200)).body.banner,
      ).toBeNull();

      const enqueue = jest
        .spyOn(ctx.app.get(EmailService), 'enqueueNotice')
        .mockResolvedValue();
      try {
        const preview = await http()
          .post('/v1/platform/communication/broadcast/preview')
          .set(cookieHeaders(ctx.admin))
          .send({ segment: 'all' })
          .expect(200);
        // The admin and the member (verified); the unverified admin is left out.
        expect(preview.body.data).toEqual({ recipients: 2, tooMany: false });
        const changed = await http()
          .post('/v1/platform/communication/broadcast')
          .set(cookieHeaders(ctx.admin))
          .send({
            segment: 'all',
            subject: 'Novidade',
            body: 'Agora dá para emitir NFC-e.',
            expectedRecipients: 3,
          })
          .expect(409);
        expect(changed.body.code).toBe('ERROR_BROADCAST_RECIPIENTS_CHANGED');
        expect(enqueue).not.toHaveBeenCalled();
        const sent = await http()
          .post('/v1/platform/communication/broadcast')
          .set(cookieHeaders(ctx.admin))
          .send({
            segment: 'all',
            subject: 'Novidade',
            body: 'Agora dá para emitir NFC-e.\n\nQualquer dúvida, responda.',
            expectedRecipients: 2,
          })
          .expect(202);
        expect(sent.body.data).toEqual({ sent: 2 });
        expect(enqueue).toHaveBeenCalledTimes(2);
        expect(enqueue.mock.calls[0][1].subject).toBe('Novidade');
      } finally {
        enqueue.mockRestore();
      }
      expect(
        await auditCount(
          `action IN ('communication_changed','broadcast_sent') AND success`,
          [],
        ),
      ).toBe(4);
    });

    it('verificação em duas etapas: admin sem ela só usa o Admin depois de ativar; o suporte remove a de um cliente', async () => {
      const twoFactor = ctx.table('auth_user_two_factor');
      await ctx.owner.query(
        `DELETE FROM ${twoFactor} WHERE auth_user_id = $1`,
        [ctx.admin.userId],
      );
      try {
        const blocked = await http()
          .get('/v1/platform/users')
          .set(cookieHeaders(ctx.admin))
          .expect(403);
        expect(blocked.body.code).toBe('ERROR_TWO_FACTOR_SETUP_REQUIRED');
        const status = await http()
          .get('/v1/auth/two-factor')
          .set(cookieHeaders(ctx.admin))
          .expect(200);
        expect(status.body.data).toMatchObject({
          enabled: false,
          required: true,
        });
      } finally {
        await ctx.owner.query(
          `INSERT INTO ${twoFactor} (auth_user_id,secret_encrypted,enabled_at) VALUES ($1,'seeded',now())`,
          [ctx.admin.userId],
        );
      }

      const reset = (reason = 'perdeu o celular e os códigos') =>
        http()
          .post(`/v1/platform/users/${ctx.member.userId}/two-factor/reset`)
          .set(cookieHeaders(ctx.admin))
          .send({ reason });
      const off = await reset().expect(409);
      expect(off.body.code).toBe('ERROR_TWO_FACTOR_NOT_ENABLED');
      await ctx.owner.query(
        `INSERT INTO ${twoFactor} (auth_user_id,secret_encrypted,enabled_at) VALUES ($1,'seeded',now())`,
        [ctx.member.userId],
      );
      const detail = async () =>
        (
          await http()
            .get(`/v1/platform/users/${ctx.member.userId}`)
            .set(cookieHeaders(ctx.admin))
            .expect(200)
        ).body.data.user.twoFactorEnabledAt as string | null;
      expect(await detail()).toEqual(expect.any(String));
      await reset('x').expect(400);
      expect((await reset().expect(200)).body.data).toEqual({ removed: true });
      expect(await detail()).toBeNull();
      expect(
        await ctx.owner.query(
          `SELECT 1 FROM ${twoFactor} WHERE auth_user_id = $1`,
          [ctx.member.userId],
        ),
      ).toHaveLength(0);
      expect(
        await auditCount(
          `action = 'two_factor_reset' AND success AND target_user_id = $1`,
          [ctx.member.userId],
        ),
      ).toBe(1);
    });

    it('ver como o cliente: só leitura, ao lado da sessão do admin, e sair devolve o admin', async () => {
      await http()
        .post(`/v1/platform/users/${ctx.member.userId}/impersonate`)
        .set(cookieHeaders(ctx.admin))
        .send({ tenantId: ctx.member.tenantId, reason: 'x' })
        .expect(400);
      await http()
        .post(`/v1/platform/users/${ctx.member.userId}/impersonate`)
        .set(cookieHeaders(ctx.admin))
        .send({
          tenantId: ctx.admin.tenantId,
          reason: 'workspace de outra pessoa',
        })
        .expect(404);
      const refused = await http()
        .post(`/v1/platform/users/${ctx.admin.userId}/impersonate`)
        .set(cookieHeaders(ctx.admin))
        .send({ tenantId: ctx.admin.tenantId, reason: 'a mim mesmo' })
        .expect(409);
      expect(refused.body.code).toBe('ERROR_CANNOT_IMPERSONATE_PLATFORM_ADMIN');

      const started = await http()
        .post(`/v1/platform/users/${ctx.member.userId}/impersonate`)
        .set(cookieHeaders(ctx.admin))
        .send({ tenantId: ctx.member.tenantId, reason: 'cliente relatou erro' })
        .expect(200);
      const setCookie = ([] as string[]).concat(
        started.headers['set-cookie'] ?? [],
      );
      const pair = setCookie
        .map((c) => c.split(';')[0])
        .find((c) => c.startsWith('gf_impersonation_dev='))!;
      expect(pair).toBeDefined();
      expect(setCookie.join(';')).toMatch(/HttpOnly/i);

      const viewing = { cookie: `${ctx.admin.cookie}; ${pair}` };
      // Alone the cookie is worth nothing.
      await http()
        .get('/v1/auth/session')
        .set({ Cookie: pair, Origin: ORIGIN })
        .expect(401);
      const session = await http()
        .get('/v1/auth/session')
        .set(cookieHeaders(viewing))
        .expect(200);
      expect(session.body.data.isPlatformAdmin).toBe(false);
      expect(session.body.data.profile.email).toBe(
        (
          await ctx.owner.query(
            `SELECT email FROM ${ctx.table('auth_users')} WHERE id = $1`,
            [ctx.member.userId],
          )
        )[0].email,
      );
      expect(session.body.data.impersonation).toMatchObject({
        reason: 'cliente relatou erro',
      });
      const csrf = session.body.data.csrfToken as string;
      await http().get('/v1/companies').set(cookieHeaders(viewing)).expect(200);
      // The admin area is not the customer's.
      await http()
        .get('/v1/platform/overview')
        .set(cookieHeaders(viewing))
        .expect(404);
      const blocked = await http()
        .post('/v1/auth/session/tenant')
        .set(cookieHeaders({ ...viewing, csrf }))
        .send({ tenantId: ctx.member.tenantId })
        .expect(403);
      expect(blocked.body.code).toBe('ERROR_IMPERSONATION_READ_ONLY');
      // The customer's own session was not signed out.
      await http()
        .get('/v1/companies')
        .set(cookieHeaders(ctx.member))
        .expect(200);

      await http()
        .post('/v1/auth/session/logout')
        .set(cookieHeaders({ ...viewing, csrf }))
        .expect(204);
      const back = await http()
        .get('/v1/auth/session')
        .set(cookieHeaders(viewing))
        .expect(200);
      expect(back.body.data.isPlatformAdmin).toBe(true);
      expect(back.body.data.impersonation).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(
        await auditCount(
          `action IN ('impersonation_started','impersonation_ended') AND success AND target_user_id = $1`,
          [ctx.member.userId],
        ),
      ).toBe(2);
    });

    it('excluir conta (LGPD): confere o e-mail, apaga os dados, bloqueia para sempre e não reativa', async () => {
      const [{ email }] = await ctx.owner.query(
        `SELECT email FROM ${ctx.table('auth_users')} WHERE id = $1`,
        [ctx.member.userId],
      );
      // The own workspace has the person's id (as at sign-up).
      await ctx.owner.query(
        `INSERT INTO ${ctx.table('tenants')} (id) VALUES ($1)`,
        [ctx.member.userId],
      );
      await ctx.owner.query(
        `INSERT INTO ${ctx.table('tenant_memberships')} (auth_user_id,tenant_id,role) VALUES ($1,$1,'admin')`,
        [ctx.member.userId],
      );
      const mismatch = await http()
        .post(`/v1/platform/users/${ctx.member.userId}/delete`)
        .set(cookieHeaders(ctx.admin))
        .send({
          reason: 'pedido do titular',
          confirmEmail: 'outro@example.com',
        })
        .expect(400);
      expect(mismatch.body.code).toBe('ERROR_DELETION_CONFIRMATION_MISMATCH');
      const adminRefused = await http()
        .post(`/v1/platform/users/${ctx.admin.userId}/delete`)
        .set(cookieHeaders(ctx.admin))
        .send({
          reason: 'pedido do titular',
          confirmEmail: (
            await ctx.owner.query(
              `SELECT email FROM ${ctx.table('auth_users')} WHERE id = $1`,
              [ctx.admin.userId],
            )
          )[0].email,
        })
        .expect(409);
      expect(adminRefused.body.code).toBe('ERROR_CANNOT_DELETE_PLATFORM_ADMIN');

      const deleted = await http()
        .post(`/v1/platform/users/${ctx.member.userId}/delete`)
        .set(cookieHeaders(ctx.admin))
        .send({
          reason: 'pedido do titular por e-mail',
          confirmEmail: String(email).toUpperCase(),
        })
        .expect(200);
      expect(deleted.body.data.deletedAt).toEqual(expect.any(String));

      // The person's session ended with the deletion.
      await http()
        .get('/v1/auth/session')
        .set(cookieHeaders(ctx.member))
        .expect(401);
      const detail = await http()
        .get(`/v1/platform/users/${ctx.member.userId}`)
        .set(cookieHeaders(ctx.admin))
        .expect(200);
      expect(detail.body.data.user.email).toMatch(/@excluido\.invalid$/);
      expect(detail.body.data.user.deletedAt).toEqual(expect.any(String));
      expect(detail.body.data.workspaces).toEqual([]);

      const again = await http()
        .post(`/v1/platform/users/${ctx.member.userId}/delete`)
        .set(cookieHeaders(ctx.admin))
        .send({ reason: 'de novo', confirmEmail: 'x@y.z' })
        .expect(409);
      expect(again.body.code).toBe('ERROR_ACCOUNT_ALREADY_DELETED');
      const reactivate = await http()
        .post(`/v1/platform/tenants/${ctx.member.userId}/reactivate`)
        .set(cookieHeaders(ctx.admin))
        .send({ reason: 'tentar reabrir' })
        .expect(409);
      expect(reactivate.body.code).toBe('ERROR_ACCOUNT_ALREADY_DELETED');
      await http()
        .post(`/v1/platform/users/${ctx.member.userId}/impersonate`)
        .set(cookieHeaders(ctx.admin))
        .send({ tenantId: ctx.member.tenantId, reason: 'ver a conta excluída' })
        .expect(409);
      const audit: Array<{ payload: Record<string, unknown>; reason: string }> =
        await ctx.owner.query(
          `SELECT payload, reason FROM ${ctx.table('platform_admin_audit_events')} WHERE action = 'account_deleted' AND success`,
        );
      expect(audit).toHaveLength(1);
      expect(audit[0].reason).toBe('pedido do titular por e-mail');
      expect(JSON.stringify(audit[0].payload)).not.toContain(String(email));
    });
  },
);
