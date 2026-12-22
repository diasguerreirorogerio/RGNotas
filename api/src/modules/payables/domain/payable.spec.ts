import { PayablesService, civilDate } from '../application/payables.service';
import {
  installmentsOf,
  PayablesRepository,
  type NewPayable,
  type NoteWithXml,
  type Payable,
  type PayableQuery,
  type PayableScope,
  type PayableStatus,
} from './payable';

const dup = (n: string, due: string, value: string) =>
  `<dup><nDup>${n}</nDup><dVenc>${due}</dVenc><vDup>${value}</vDup></dup>`;
const note = (cobr: string) =>
  `<nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe>${cobr}</infNFe></NFe></nfeProc>`;

describe('installments of a received NF-e', () => {
  it('reads every cobr/dup', () => {
    expect(
      installmentsOf(
        note(
          `<cobr>${dup('001', '2027-01-10', '150.00')}${dup('002', '2027-02-10', '150.5')}</cobr>`,
        ),
      ),
    ).toEqual([
      { number: '001', dueDate: '2027-01-10', amount: '150.00' },
      { number: '002', dueDate: '2027-02-10', amount: '150.50' },
    ]);
  });

  it('a note paid at once (no cobr) has none, and broken installments are left out', () => {
    expect(installmentsOf(note(''))).toEqual([]);
    expect(
      installmentsOf(note(`<cobr>${dup('1', 'amanha', '10.00')}</cobr>`)),
    ).toEqual([]);
  });
});

class MemoryPayables extends PayablesRepository {
  items: Payable[] = [];
  list(_scope: PayableScope, query: PayableQuery): Promise<Payable[]> {
    return Promise.resolve(
      this.items.filter(
        (item) => !query.status || item.status === query.status,
      ),
    );
  }
  create(_scope: PayableScope, input: NewPayable): Promise<Payable> {
    const created: Payable = {
      id: String(this.items.length + 1),
      companyId: 'c1',
      purchaseNoteId: input.purchaseNoteId ?? null,
      installment: input.installment ?? null,
      supplierTaxId: input.supplierTaxId ?? null,
      supplierName: input.supplierName,
      description: input.description ?? null,
      dueDate: input.dueDate,
      amount: input.amount,
      status: 'open',
      paidAt: null,
      createdAt: new Date(),
    };
    this.items.push(created);
    return Promise.resolve(created);
  }
  createMissing(): Promise<number> {
    return Promise.resolve(0);
  }
  setStatus(
    _scope: PayableScope,
    id: string,
    status: PayableStatus,
  ): Promise<Payable | null> {
    const found = this.items.find((item) => item.id === id);
    if (found) found.status = status;
    return Promise.resolve(found ?? null);
  }
  notesWithXml(): Promise<NoteWithXml[]> {
    return Promise.resolve([]);
  }
}

describe('payables summary', () => {
  const scope: PayableScope = {
    tenantId: 't1',
    environment: 'test',
    companyId: 'c1',
  };

  it('splits the open bills into overdue, next 7 days and all open', async () => {
    const repo = new MemoryPayables();
    const service = new PayablesService(repo);
    const now = new Date('2026-12-21T15:00:00Z');
    expect(civilDate(now)).toBe('2026-12-21');
    await service.create(scope, {
      supplierName: 'A',
      dueDate: '2026-12-20',
      amount: '10.00',
    });
    await service.create(scope, {
      supplierName: 'B',
      dueDate: '2026-12-21',
      amount: '20.00',
    });
    await service.create(scope, {
      supplierName: 'C',
      dueDate: '2026-12-28',
      amount: '30.00',
    });
    await service.create(scope, {
      supplierName: 'D',
      dueDate: '2027-01-30',
      amount: '40.00',
    });
    const paid = await service.create(scope, {
      supplierName: 'E',
      dueDate: '2026-12-19',
      amount: '50.00',
    });
    await service.markPaid(scope, paid.id);
    expect(await service.summary(scope, now)).toEqual({
      overdue: { count: 1, total: '10.00' },
      nextSevenDays: { count: 2, total: '50.00' },
      open: { count: 4, total: '100.00' },
    });
  });

  it('answers PAYABLE_NOT_FOUND for a bill of another company', async () => {
    const service = new PayablesService(new MemoryPayables());
    await expect(service.markPaid(scope, 'nope')).rejects.toMatchObject({
      response: { code: 'PAYABLE_NOT_FOUND' },
    });
  });
});
