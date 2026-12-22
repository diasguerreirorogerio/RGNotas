import {
  SUBSTITUTION_WINDOW_HOURS,
  substitutionKeyProblem,
  substitutionProblem,
} from './nfce-substitution';

// cUF(2) AAMM(4) CNPJ(14) mod(2) serie(3) nNF(9) tpEmis(1) cNF(8) cDV(1).
const key = (model: string, tpEmis: string, number = '000000001') =>
  `35261212345678000195${model}001${number}${tpEmis}123456780`;
const NORMAL = key('65', '1');
const OFFLINE = key('65', '9', '000000002');

const note = (overrides: Record<string, unknown> = {}) =>
  ({
    companyId: 'company-1',
    status: 'authorized',
    items: [{}, {}],
    totals: { vNF: '35.90' },
    authorizedAt: new Date('2026-12-20T10:00:00Z'),
    ...overrides,
  }) as never;

describe('cancellation by substitution of a NFC-e', () => {
  it('builds the keys used below with the right model and tpEmis', () => {
    expect(NORMAL).toHaveLength(44);
    expect(NORMAL.slice(20, 22)).toBe('65');
    expect(NORMAL[34]).toBe('1');
    expect(OFFLINE[34]).toBe('9');
  });

  it('accepts a normal NFC-e replaced by an off-line one', () => {
    expect(
      substitutionKeyProblem({ model: 65, accessKey: NORMAL }, OFFLINE),
    ).toBeNull();
  });

  it.each([
    [{ model: 55, accessKey: key('55', '1') }, OFFLINE, 'NOT_NFCE'],
    [{ model: 65, accessKey: OFFLINE }, NORMAL, 'NOT_NORMAL_EMISSION'],
    [{ model: 65, accessKey: NORMAL }, '123', 'SUBSTITUTE_KEY_INVALID'],
    [
      { model: 65, accessKey: NORMAL },
      key('55', '9'),
      'SUBSTITUTE_KEY_INVALID',
    ],
    [{ model: 65, accessKey: NORMAL }, NORMAL, 'SUBSTITUTE_IS_SAME_NOTE'],
    [
      { model: 65, accessKey: NORMAL },
      key('65', '1', '000000003'),
      'SUBSTITUTE_NOT_OFFLINE',
    ],
  ] as const)('refuses by the keys: %#', (current, substitute, problem) => {
    expect(substitutionKeyProblem(current, substitute)).toBe(problem);
  });

  const now = new Date('2026-12-21T10:00:00Z');

  it('accepts matching notes within the window', () => {
    expect(substitutionProblem(note(), note(), now)).toBeNull();
  });

  it.each([
    [null, 'SUBSTITUTE_NOT_FOUND'],
    [note({ companyId: 'company-2' }), 'SUBSTITUTE_OTHER_COMPANY'],
    [note({ status: 'pending' }), 'SUBSTITUTE_NOT_AUTHORIZED'],
    [note({ totals: { vNF: '35.91' } }), 'TOTAL_DIFFERS'],
    [note({ items: [{}] }), 'ITEMS_DIFFER'],
  ])('refuses by the substitute: %#', (substitute, problem) => {
    expect(substitutionProblem(note(), substitute, now)).toBe(problem);
  });

  it(`refuses after ${SUBSTITUTION_WINDOW_HOURS} hours from the authorization`, () => {
    const late = new Date(
      new Date('2026-12-20T10:00:00Z').getTime() +
        (SUBSTITUTION_WINDOW_HOURS * 3600 + 1) * 1000,
    );
    expect(substitutionProblem(note(), note(), late)).toBe('DEADLINE_PASSED');
  });
});
