import { MeiReportService } from './mei-report.service';
import {
  MeiReportRepository,
  type MeiActivityCents,
} from '../domain/mei-report';

class FakeRepository extends MeiReportRepository {
  saved: Array<[number, number, MeiActivityCents]> = [];
  unbilled = new Map<number, MeiActivityCents>();
  companyIsLive = jest.fn(async () => true);
  withNote = jest.fn(
    async () => new Map([[2, { commerce: 1000, industry: 0, services: 250 }]]),
  );
  withoutNote = jest.fn(async () => this.unbilled);
  setWithoutNote = jest.fn(
    async (
      _tenant: string,
      _company: string,
      year: number,
      month: number,
      cents: MeiActivityCents,
    ) => {
      this.saved.push([year, month, cents]);
      this.unbilled.set(month, cents);
    },
  );
}

const company = {
  id: 'c1',
  legalName: 'Loja da Ana MEI',
  taxId: '11222333000181',
};

function service(regime = 'MEI') {
  const repository = new FakeRepository();
  const companies = { findById: jest.fn(async () => company) };
  const profiles = { current: jest.fn(async () => ({ taxRegime: regime })) };
  return {
    repository,
    companies,
    reports: new MeiReportService(
      repository,
      companies as never,
      profiles as never,
    ),
  };
}

describe('MeiReportService', () => {
  it('reports the year with the company and whether it is a MEI', async () => {
    const { reports } = service();
    const view = await reports.report('t1', 'live', 'c1', 2026);
    expect(view.company).toEqual(company);
    expect(view.isMei).toBe(true);
    expect(view.live).toBe(true);
    expect(view.months[1].withNote).toEqual({
      commerce: 1000,
      industry: 0,
      services: 250,
    });
    expect(view.totals.total).toBe(1250);
  });

  it('a company that is not MEI still gets the report, marked', async () => {
    const { reports } = service('SIMPLES');
    expect((await reports.report('t1', 'live', 'c1', 2026)).isMei).toBe(false);
  });

  it('saves what was sold without a note in cents and returns the new report', async () => {
    const { reports, repository, companies } = service();
    const view = await reports.setWithoutNote('t1', 'live', 'c1', 2026, 2, {
      commerce: 10.5,
      industry: 0,
      services: 1,
    });
    expect(companies.findById).toHaveBeenCalledWith('c1', 't1', 'live');
    expect(repository.saved).toEqual([
      [2026, 2, { commerce: 1050, industry: 0, services: 100 }],
    ]);
    expect(view.months[1].withoutNote.commerce).toBe(1050);
    expect(view.months[1].total).toBe(1250 + 1150);
  });
});
