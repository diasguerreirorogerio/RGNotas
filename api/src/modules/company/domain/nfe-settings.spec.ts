import { crtForRegime } from './nfe-settings';

describe('crtForRegime', () => {
  it('maps Simples Nacional to 1 and MEI to 4', () => {
    expect(crtForRegime('SIMPLES_NACIONAL')).toBe(1);
    expect(crtForRegime('MEI')).toBe(4);
  });

  it('maps Lucro Presumido and Lucro Real to 3 (regime normal)', () => {
    expect(crtForRegime('LUCRO_PRESUMIDO')).toBe(3);
    expect(crtForRegime('LUCRO_REAL')).toBe(3);
  });

  it('has no CRT for the other regimes or an unknown profile', () => {
    for (const regime of ['OUTRO_REGIME', 'UNKNOWN', null, undefined])
      expect(crtForRegime(regime)).toBeNull();
  });
});
