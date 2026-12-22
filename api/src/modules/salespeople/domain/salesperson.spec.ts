import {
  commissionOf,
  commissionReport,
  monthRange,
  type Salesperson,
} from './salesperson';

const person = (over: Partial<Salesperson>): Salesperson => ({
  id: 's1',
  companyId: 'c1',
  name: 'Ana',
  commissionPercent: '2.50',
  active: true,
  memberEmail: null,
  maxDiscountPercent: null,
  monthlyGoalCents: null,
  createdAt: new Date('2026-12-01T12:00:00Z'),
  ...over,
});

describe('commissionOf', () => {
  it('multiplies in exact cents and rounds half up', () => {
    expect(commissionOf('1000.00', '2.50')).toBe('25.00');
    expect(commissionOf('10.10', '5.00')).toBe('0.51'); // 0.505 → 0.51
    expect(commissionOf('0.00', '10.00')).toBe('0.00');
    expect(commissionOf('1234.56', '0.00')).toBe('0.00');
    expect(commissionOf('99999999.99', '100.00')).toBe('99999999.99');
  });
});

describe('monthRange', () => {
  it('starts and ends the month at midnight in São Paulo', () => {
    expect(monthRange('2026-12')).toEqual({
      from: new Date('2026-12-01T03:00:00Z'),
      to: new Date('2027-01-01T03:00:00Z'),
    });
    expect(monthRange('2026-13')).toBeNull();
    expect(monthRange('26-12')).toBeNull();
  });
});

describe('commissionReport', () => {
  it('lists every active salesperson, the one who sold most first, and an inactive one only with sales', () => {
    const report = commissionReport(
      [
        person({ id: 's1', name: 'Ana' }),
        person({ id: 's2', name: 'Bruno', commissionPercent: '3.00' }),
        person({ id: 's3', name: 'Carla', active: false }),
        person({ id: 's4', name: 'Davi', active: false }),
      ],
      [
        { salespersonId: 's2', notes: 4, total: '800.00' },
        { salespersonId: 's1', notes: 2, total: '100.00' },
        { salespersonId: 's4', notes: 1, total: '50.00' },
      ],
    );
    expect(report.map((line) => line.name)).toEqual(['Bruno', 'Ana', 'Davi']);
    expect(report[0]).toMatchObject({
      notes: 4,
      total: '800.00',
      commission: '24.00',
    });
    expect(report[1].commission).toBe('2.50');
  });

  it('shows a salesperson with no sales with zero', () => {
    expect(commissionReport([person({})], [])[0]).toMatchObject({
      notes: 0,
      total: '0.00',
      commission: '0.00',
    });
  });
});
