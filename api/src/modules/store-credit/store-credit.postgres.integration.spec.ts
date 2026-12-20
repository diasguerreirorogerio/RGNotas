import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import type { NfeDocumentProps } from '@/modules/nfe/domain/nfe-document';
import type { NfeStatus } from '@/modules/nfe/domain/nfe-status';
import { TypeormNfeStoreCredit } from '@/modules/nfe/infra/typeorm-nfe-store-credit';
import {
  createPostgresHarness,
  describePostgres,
  type PostgresHarness,
} from '@/modules/nfe/testing/postgres-harness';
import type { StoreCreditScope } from './domain/store-credit';
import { TypeormStoreCreditRepository } from './infra/typeorm-store-credit.repository';

describePostgres('Store credit (RLS integration)', () => {
  let h: PostgresHarness;
  let repo: TypeormStoreCreditRepository;
  let scope: StoreCreditScope;
  const taxId = '52998224725';

  beforeAll(async () => {
    h = await createPostgresHarness('fiado');
    repo = new TypeormStoreCreditRepository(h.runtime);
    scope = { tenantId: h.tenantId, environment: 'test' };
    await h.admin.query(
      `INSERT INTO "${h.schema}".customers (tenant_id, environment, tax_id, name, email) VALUES ($1, 'test', $2, 'Maria Souza', 'maria@example.com')`,
      [h.tenantId, taxId],
    );
  }, 60000);

  afterAll(async () => {
    await h?.close();
  });

  it('opens a receivable when the fiado sale is authorized and cancels it with the note', async () => {
    await expect(repo.setTerms(scope, taxId, 50000, 15)).resolves.toBe(true);
    await expect(
      repo.setTerms(scope, '11222333000181', 100, null),
    ).resolves.toBe(false);

    let current: EntityManager = h.runtime.manager;
    const credit = new TypeormNfeStoreCredit({
      manager: () => current,
    } as never);
    credit.now = () => new Date('2026-12-20T15:00:00Z');
    const note = {
      id: randomUUID(),
      tenantId: h.tenantId,
      environment: 'test',
      companyId: h.companyId,
      model: 65,
      number: 31,
      recipient: { taxId, name: '', email: null },
      payment: {
        payments: [
          { tPag: '01', amount: '10.00' },
          { tPag: '05', amount: '120.00' },
        ],
        change: '0.00',
      },
    } as unknown as NfeDocumentProps;
    const settle = (to: NfeStatus) =>
      runWithTenant(h.tenantId, () =>
        h.runtime.transaction(async (manager) => {
          current = manager;
          await credit.settle(note, to);
        }),
      );

    await settle('contingency_pending');
    await settle('authorized');
    const account = await repo.account(scope, taxId, '2026-12-20');
    expect(account).toMatchObject({
      name: 'Maria Souza',
      limitCents: 50000,
      days: 15,
      openCents: 12000,
      overdueCents: 0,
      availableCents: 38000,
    });
    const debts = await repo.debts(scope, taxId);
    expect(
      debts.map((d) => [
        d.documentType,
        d.documentNumber,
        d.amountCents,
        d.dueDate,
      ]),
    ).toEqual([['nfce', '31', 12000, '2027-01-04']]);
    await expect(
      repo.account(scope, taxId, '2027-01-05'),
    ).resolves.toMatchObject({
      overdueCents: 12000,
    });
    await expect(repo.accounts(scope, '2026-12-20')).resolves.toHaveLength(1);

    await settle('cancelled');
    await expect(
      repo.account(scope, taxId, '2026-12-20'),
    ).resolves.toMatchObject({
      openCents: 0,
      availableCents: 50000,
    });
    // A cancelled note does not come back as a debt when it is settled again.
    await expect(repo.debts(scope, taxId)).resolves.toEqual([]);
  });

  it('keeps another workspace out', async () => {
    await expect(
      repo.account(
        { tenantId: randomUUID(), environment: 'test' },
        taxId,
        '2026-12-20',
      ),
    ).resolves.toBeNull();
  });
});
