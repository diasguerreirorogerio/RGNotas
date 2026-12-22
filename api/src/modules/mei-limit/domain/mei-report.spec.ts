import { buildMeiReport, isIndustryCfop, zeroActivities } from './mei-report';

describe('monthly report of gross revenue of a MEI', () => {
  it('sale of own production is industry; resale and anything else is commerce', () => {
    expect(isIndustryCfop('5101')).toBe(true);
    expect(isIndustryCfop('6101')).toBe(true);
    expect(isIndustryCfop('5401')).toBe(true);
    expect(isIndustryCfop('5102')).toBe(false);
    expect(isIndustryCfop('5405')).toBe(false);
    expect(isIndustryCfop('6108')).toBe(false);
  });

  it('has the twelve months, zeros where nothing was sold, and the totals of the year', () => {
    const report = buildMeiReport(
      2026,
      new Map([
        [1, { commerce: 10000, industry: 0, services: 5000 }],
        [3, { commerce: 0, industry: 2000, services: 0 }],
      ]),
      new Map([[1, { commerce: 300, industry: 0, services: 0 }]]),
    );
    expect(report.months).toHaveLength(12);
    expect(report.months[0]).toEqual({
      month: 1,
      withNote: { commerce: 10000, industry: 0, services: 5000 },
      withoutNote: { commerce: 300, industry: 0, services: 0 },
      total: 15300,
    });
    expect(report.months[1]).toEqual({
      month: 2,
      withNote: zeroActivities(),
      withoutNote: zeroActivities(),
      total: 0,
    });
    expect(report.totals).toEqual({
      withNote: { commerce: 10000, industry: 2000, services: 5000 },
      withoutNote: { commerce: 300, industry: 0, services: 0 },
      total: 17300,
    });
  });
});
