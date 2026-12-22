import { computeDifal, interstateRate } from './difal';

describe('DIFAL', () => {
  it('base única: the internal rate of the destination less the interstate one, all to the destination', () => {
    // 1000.00 x (18% - 12%) = 60.00; FCP 2% = 20.00.
    expect(
      computeDifal(100000, {
        pICMSInter: '12.00',
        pICMSUFDest: 18,
        pFCPUFDest: 2,
      }),
    ).toEqual({
      vBCUFDest: '1000.00',
      vBCFCPUFDest: '1000.00',
      pFCPUFDest: '2.0000',
      pICMSUFDest: '18.0000',
      pICMSInter: '12.00',
      pICMSInterPart: '100.0000',
      vFCPUFDest: '20.00',
      vICMSUFDest: '60.00',
      vICMSUFRemet: '0.00',
    });
  });

  it('base dupla: the interstate ICMS out, the internal one (with the FCP) in', () => {
    // (1000 - 70) / (1 - 0.20) = 1162.50; 1162.50 x 18% - 70 = 209.25 - 70 = 139.25; FCP 23.25.
    expect(
      computeDifal(100000, {
        pICMSInter: '7.00',
        pICMSUFDest: 18,
        pFCPUFDest: 2,
        base: 'double',
      }),
    ).toMatchObject({
      vBCUFDest: '1162.50',
      vICMSUFDest: '139.25',
      vFCPUFDest: '23.25',
    });
  });

  it('without FCP the FCP fields are left out', () => {
    const difal = computeDifal(10000, { pICMSInter: '4.00', pICMSUFDest: 17 });
    expect(difal.vFCPUFDest).toBeUndefined();
    expect(difal.pFCPUFDest).toBeUndefined();
    expect(difal.vICMSUFDest).toBe('13.00');
  });

  it('accepts only the interstate rates of the layout', () => {
    expect(interstateRate('12.0000')).toBe('12.00');
    expect(interstateRate(7)).toBe('7.00');
    expect(interstateRate('18.0000')).toBeNull();
  });
});
