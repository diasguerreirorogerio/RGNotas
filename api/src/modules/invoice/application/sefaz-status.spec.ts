import { sefazOutages } from './sefaz-status';

const since = new Date('2026-12-16T13:00:00Z');

describe('sefazOutages', () => {
  it('lists only the down authorities of the companies UFs, in the account environment', () => {
    const out = sefazOutages(
      ['go', 'GO', 'SP', undefined, 'XX'],
      'test',
      [
        { authority: 'nfce-go-2', available: false, since, retryAt: null },
        { authority: 'nfe-go-2', available: true, since: null, retryAt: null },
        // Production and another UF do not matter to a test account in GO/SP.
        { authority: 'nfce-go-1', available: false, since, retryAt: null },
        { authority: 'nfe-mg-2', available: false, since, retryAt: null },
      ],
      [
        {
          authority: 'nfe-sp-2',
          reachable: false,
          checkedAt: '2026-12-16T13:05:00Z',
        },
      ],
    );
    expect(out).toEqual([
      {
        authority: 'nfce-go-2',
        model: 65,
        ufs: ['GO'],
        authorizer: 'GO',
        available: false,
        since,
      },
      {
        authority: 'nfe-sp-2',
        model: 55,
        ufs: ['SP'],
        authorizer: 'SP',
        available: false,
        since: null,
      },
    ]);
  });

  it('groups the UFs served by the same authority and uses tpAmb 1 in production', () => {
    const out = sefazOutages(
      ['AC', 'AL'],
      'live',
      [{ authority: 'nfe-svrs-1', available: false, since, retryAt: null }],
      [],
    );
    expect(out.map((o) => [o.authority, o.ufs])).toEqual([
      ['nfe-svrs-1', ['AC', 'AL']],
    ]);
  });

  it('is empty when everything answers or there are no companies', () => {
    expect(sefazOutages(['GO'], 'test', [], [])).toEqual([]);
    expect(sefazOutages([], 'test', [], [])).toEqual([]);
  });
});
