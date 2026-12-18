import {
  CSTAT_MESSAGES,
  classifyCstat,
  explainCstat,
  REJECTION_HINTS,
} from './cstat';

describe('classifyCstat', () => {
  it.each([
    ['100', 'authorized'],
    ['150', 'authorized'],
    ['110', 'denied'],
    ['301', 'denied'],
    ['302', 'denied'],
    ['303', 'denied'],
    ['204', 'duplicate'],
    ['217', 'not_found'],
    ['108', 'unavailable'],
    ['109', 'unavailable'],
    ['103', 'processing'],
    ['105', 'processing'],
    ['225', 'rejected'],
    ['539', 'rejected'],
    ['778', 'rejected'],
    ['999', 'rejected'],
  ] as const)('%s is %s', (cStat, expected) => {
    expect(classifyCstat(cStat)).toBe(expected);
  });
});

const HINTED_CODES = [
  '204',
  '225',
  '539',
  '778',
  '897',
  '679',
  '1115',
  '1289',
  '1308',
  '1368',
];

describe('rejection hints', () => {
  it.each(HINTED_CODES)('has a hint for %s', (code) => {
    expect(explainCstat(code)).toBeTruthy();
    expect(REJECTION_HINTS[code]).toMatch(/\./);
  });

  // Stage 1 of NT 2025.002 (14/12/2026) and its v1.61 (09/12/2026).
  it.each(['1289', '1308', '1368'])('asks the accountant on %s', (code) => {
    expect(explainCstat(code)).toMatch(/contador/);
  });

  it('has no hint for an unknown code', () => {
    expect(explainCstat('1')).toBeUndefined();
  });

  it('has the wording of the codes the simulator uses', () => {
    for (const code of ['100', '302', '225', '539', '778', '204', '108'])
      expect(CSTAT_MESSAGES[code]).toBeTruthy();
  });
});
