import { computeIcmsSt } from './icms-st';

const amounts = (
  vProd: number,
  extra: Partial<Record<'vDesc' | 'vFrete' | 'vSeg' | 'vOutro', number>> = {},
) => ({
  vProd,
  vDesc: 0,
  vFrete: 0,
  vSeg: 0,
  vOutro: 0,
  ...extra,
});

describe('ICMS-ST by MVA', () => {
  it('base x (1 + MVA) x internal rate, less the ICMS of the operation', () => {
    // 100.00 with MVA 40%: base 140.00; 140.00 x 19% = 26.60; less 100.00 x 12% = 12.00 -> 14.60.
    expect(
      computeIcmsSt(amounts(10000), { pMVAST: 40, pICMSST: 19, pICMS: 12 }),
    ).toEqual({
      modBCST: 4,
      pMVAST: '40.0000',
      pICMSST: '19.0000',
      pICMS: '12.0000',
      vBC: '100.00',
      vICMS: '12.00',
      vBCST: '140.00',
      vICMSST: '14.60',
    });
  });

  it('the base is the value of the operation (freight, insurance and other in, discount out) and can be reduced', () => {
    const st = computeIcmsSt(
      amounts(10000, { vDesc: 1000, vFrete: 500, vSeg: 100, vOutro: 400 }),
      { pMVAST: 50, pICMSST: 17, pICMS: 7, pRedBCST: 10 },
    );
    // 100 - 10 + 5 + 1 + 4 = 100.00; x 1.5 x 0.9 = 135.00; 135 x 17% = 22.95; less 7.00 -> 15.95.
    expect(st).toMatchObject({
      vBC: '100.00',
      pRedBCST: '10.0000',
      vBCST: '135.00',
      vICMSST: '15.95',
    });
  });

  it('never goes below zero', () => {
    expect(
      computeIcmsSt(amounts(10000), { pMVAST: 0, pICMSST: 7, pICMS: 18 })
        .vICMSST,
    ).toBe('0.00');
  });
});
