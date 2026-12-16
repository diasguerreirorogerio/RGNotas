import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import type { AuthorityReachabilityStore } from '@/modules/portal-reachability/authority-reachability.store';
import type { PortalReachabilityStore } from '@/modules/portal-reachability/reachability.store';
import type { FiscalPortalBreaker } from '../application/fiscal-portal-breaker';
import type { InvoiceReviewService } from '../application/invoice-review.service';
import { InvoiceReviewController } from './invoice-review.controller';

describe('GET /fiscal-portal/status', () => {
  const breaker = {
    status: jest.fn().mockResolvedValue({
      environment: 'live',
      available: true,
      since: null,
      retryAt: null,
    }),
    authorities: jest.fn().mockResolvedValue([]),
  };
  const request = {
    authContext: { environment: 'live', apiKeyEnvironment: 'live' },
  } as unknown as RequestWithAuthContext;
  const build = (
    reachability: Partial<PortalReachabilityStore>,
    probed: Partial<AuthorityReachabilityStore> = { all: async () => [] },
  ) =>
    new InvoiceReviewController(
      {} as InvoiceReviewService,
      breaker as unknown as FiscalPortalBreaker,
      reachability as PortalReachabilityStore,
      probed as AuthorityReachabilityStore,
    );

  it('adds what the connection tests see to the breaker status', async () => {
    const connection = {
      state: 'gov_unreachable_from_us',
      since: '2026-11-26T15:00:00.000Z',
      ourSide: true,
    };
    const controller = build({ current: async () => connection } as never);
    const answer = await controller.portalStatus(request);
    expect(answer).toEqual({
      data: expect.objectContaining({
        available: true,
        connection: { ...connection, authorities: [] },
        authorities: [],
      }),
    });
  });

  it('still answers when the connection state cannot be read', async () => {
    const controller = build({
      current: async () => {
        throw new Error('redis down');
      },
    });
    const answer = await controller.portalStatus(request);
    expect(answer).toEqual({
      data: expect.objectContaining({
        available: true,
        connection: {
          state: 'ok',
          since: null,
          ourSide: false,
          authorities: [],
        },
      }),
    });
  });

  it('lists what each SEFAZ answered to the last probe', async () => {
    const row = {
      authority: 'nfe-sp-2',
      reachable: false,
      checkedAt: '2026-11-26T15:00:00.000Z',
    };
    const controller = build(
      { current: async () => ({ state: 'ok', since: null, ourSide: false }) },
      { all: async () => [row] },
    );
    const answer = await controller.portalStatus(request);
    expect(answer).toEqual({
      data: expect.objectContaining({
        connection: expect.objectContaining({ authorities: [row] }),
      }),
    });
  });

  it('lists the SEFAZ of the account companies that is down', async () => {
    const since = new Date('2026-12-16T13:00:00Z');
    const down = [
      { authority: 'nfce-go-1', available: false, since, retryAt: null },
    ];
    // Read twice: for `authorities` and for `sefaz`.
    breaker.authorities.mockResolvedValueOnce(down).mockResolvedValueOnce(down);
    const companies = {
      findByTenantId: jest
        .fn()
        .mockResolvedValue([{ addressState: 'GO' }, { addressState: 'GO' }]),
    };
    const controller = new InvoiceReviewController(
      {} as InvoiceReviewService,
      breaker as unknown as FiscalPortalBreaker,
      {
        current: async () => ({ state: 'ok', since: null, ourSide: false }),
      } as never,
      { all: async () => [] } as never,
      companies as never,
    );
    const answer = await controller.portalStatus({
      authContext: { ...request.authContext, activeTenantId: 't-1' },
    } as never);
    expect(answer).toEqual({
      data: expect.objectContaining({
        sefaz: [
          {
            authority: 'nfce-go-1',
            model: 65,
            ufs: ['GO'],
            authorizer: 'GO',
            available: false,
            since,
          },
        ],
      }),
    });
    expect(companies.findByTenantId).toHaveBeenCalledWith(
      't-1',
      500,
      undefined,
      'live',
    );
  });

  it('answers an empty sefaz list when the companies cannot be read', async () => {
    const controller = new InvoiceReviewController(
      {} as InvoiceReviewService,
      breaker as unknown as FiscalPortalBreaker,
      {
        current: async () => ({ state: 'ok', since: null, ourSide: false }),
      } as never,
      { all: async () => [] } as never,
      { findByTenantId: () => Promise.reject(new Error('db down')) } as never,
    );
    const answer = await controller.portalStatus(request);
    expect(answer).toEqual({ data: expect.objectContaining({ sefaz: [] }) });
  });

  it('answers with an empty list, not a 500, when Redis is down', async () => {
    const controller = build(
      { current: async () => ({ state: 'ok', since: null, ourSide: false }) },
      {
        all: async () => {
          throw new Error('redis down');
        },
      },
    );
    const answer = await controller.portalStatus(request);
    expect(answer).toEqual({
      data: expect.objectContaining({
        connection: expect.objectContaining({ authorities: [] }),
      }),
    });
  });
});
