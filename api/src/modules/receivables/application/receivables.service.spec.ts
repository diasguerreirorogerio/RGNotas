import type { ConfigService } from '@nestjs/config';
import type { EmailService } from '@/modules/email/application/email.service';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import type { WooviClient } from '@/infra/external/woovi/woovi.client';
import type { BillableDocument } from '../domain/receivable';
import {
  MemoryDocuments,
  MemoryReceivablesRepository,
  fakeWoovi,
} from '../testing/memory-receivables';
import { PixAccountService } from './pix-account.service';
import { PixChargeService } from './pix-charge.service';
import {
  ReceivableRemindersService,
  reminderStageFor,
} from './receivable-reminders.service';
import { ReceivablesService } from './receivables.service';

const KEY = Buffer.alloc(32, 7).toString('base64');
const TENANT = '11111111-1111-4111-8111-111111111111';
const OTHER = '99999999-9999-4999-8999-999999999999';
const DOC = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-10T15:00:00Z');

function setup() {
  const repo = new MemoryReceivablesRepository();
  const docs = new MemoryDocuments();
  const woovi = fakeWoovi();
  const config = {
    get: () => ({ publicApiUrl: 'https://api.example.com/', apiPrefix: 'v1' }),
  } as unknown as ConfigService;
  const cipher = new SecretsCipherService({
    getOrThrow: () => ({ secretsEncryptionKey: KEY }),
  } as unknown as ConstructorParameters<typeof SecretsCipherService>[0]);
  const accounts = new PixAccountService(
    repo,
    cipher,
    config,
    () => woovi as unknown as WooviClient,
  );
  const email = { enqueueNotice: jest.fn().mockResolvedValue(undefined) };
  const charges = new PixChargeService(
    repo,
    docs,
    accounts,
    email as unknown as EmailService,
  );
  jest.spyOn(charges, 'now').mockReturnValue(NOW);
  const doc: BillableDocument = {
    type: 'nfe',
    id: DOC,
    tenantId: TENANT,
    environment: 'test',
    companyId: '33333333-3333-4333-8333-333333333333',
    companyName: 'Padaria Boa',
    status: 'authorized',
    number: '77',
    totalCents: 15000,
    customer: { name: 'Maria Souza', taxId: null, email: 'maria@example.com' },
  };
  docs.docs.push(doc);
  const receivables = new ReceivablesService(repo, charges);
  const reminders = new ReceivableRemindersService(
    repo,
    docs,
    charges,
    email as unknown as EmailService,
  );
  return {
    repo,
    docs,
    woovi,
    accounts,
    email,
    charges,
    receivables,
    reminders,
    doc,
  };
}

describe('reminderStageFor', () => {
  it('sends the day before, on the due day and from 3 to 30 days late, once each', () => {
    expect(reminderStageFor('2026-12-11', '2026-12-10', 0)).toBe(1);
    expect(reminderStageFor('2026-12-10', '2026-12-10', 1)).toBe(2);
    expect(reminderStageFor('2026-12-10', '2026-12-10', 2)).toBeNull();
    expect(reminderStageFor('2026-12-08', '2026-12-10', 2)).toBeNull();
    expect(reminderStageFor('2026-12-07', '2026-12-10', 2)).toBe(3);
    expect(reminderStageFor('2026-11-10', '2026-12-10', 0)).toBe(3);
    expect(reminderStageFor('2026-11-09', '2026-12-10', 0)).toBeNull();
    expect(reminderStageFor('2026-12-07', '2026-12-10', 3)).toBeNull();
    expect(reminderStageFor('2026-12-15', '2026-12-10', 0)).toBeNull();
  });
});

describe('ReceivablesService', () => {
  it('registers a receivable without Pix and needs no Woovi account', async () => {
    const { charges, woovi } = setup();
    const result = await charges.create(DOC, TENANT, 'test', {
      pix: false,
      dueDays: 5,
      remind: true,
    });
    expect(result.charge.pix).toBeNull();
    expect(result.charge.remind).toBe(true);
    expect(result.charge.dueDate).toBe('2026-12-15');
    expect(woovi.createCharge).not.toHaveBeenCalled();
  });

  it('refuses the e-mail with the Pix code when there is no Pix', async () => {
    const { charges } = setup();
    await expect(
      charges.create(DOC, TENANT, 'test', { pix: false, sendEmail: true }),
    ).rejects.toMatchObject({
      response: { code: 'RECEIVABLE_EMAIL_NEEDS_PIX' },
    });
  });

  it('lists with the summary and flags what is overdue', async () => {
    const { charges, receivables, repo } = setup();
    await charges.create(DOC, TENANT, 'test', { pix: false, dueDays: 1 });
    repo.rows[0].dueDate = '2026-12-01';
    const list = await receivables.list(TENANT, 'test', { filter: 'overdue' });
    expect(list.today).toBe('2026-12-10');
    expect(list.total).toBe(1);
    expect(list.items[0]).toMatchObject({ overdue: true, status: 'open' });
    expect(list.summary.overdue).toEqual({ count: 1, cents: 15000 });
    expect(list.summary.open).toEqual({ count: 1, cents: 15000 });
    expect(
      (await receivables.list(TENANT, 'live', { filter: 'all' })).total,
    ).toBe(0);
  });

  it('marks as paid by hand on the given day, and cancels the Pix at Woovi', async () => {
    const { accounts, charges, receivables, woovi } = setup();
    await accounts.connect(TENANT, 'test', 'Q2xpZW50X0lkXzEyMzQ1Njc4OTA=');
    const { charge } = await charges.create(DOC, TENANT, 'test', {});
    const paid = await receivables.markPaid(
      charge.id,
      TENANT,
      'test',
      '2026-12-09',
    );
    expect(paid).toMatchObject({ status: 'paid', paidVia: 'manual' });
    expect(paid.paidAt).toBe('2026-12-09T15:00:00.000Z');
    expect(woovi.deleteCharge).toHaveBeenCalled();
    await expect(
      receivables.markPaid(charge.id, TENANT, 'test'),
    ).rejects.toMatchObject({ response: { code: 'RECEIVABLE_NOT_OPEN' } });
  });

  it('records a Pix paid meanwhile as paid by Pix', async () => {
    const { accounts, charges, receivables, woovi, repo } = setup();
    await accounts.connect(TENANT, 'test', 'Q2xpZW50X0lkXzEyMzQ1Njc4OTA=');
    const { charge } = await charges.create(DOC, TENANT, 'test', {});
    woovi.charges.set(repo.rows[0].pix!.correlationId, {
      status: 'COMPLETED',
      value: 15000,
    });
    const paid = await receivables.markPaid(charge.id, TENANT, 'test');
    expect(paid.paidVia).toBe('pix');
    expect(woovi.deleteCharge).not.toHaveBeenCalled();
  });

  it('refuses a future payment date', async () => {
    const { charges, receivables } = setup();
    const { charge } = await charges.create(DOC, TENANT, 'test', {
      pix: false,
    });
    await expect(
      receivables.markPaid(charge.id, TENANT, 'test', '2099-01-01'),
    ).rejects.toMatchObject({
      response: { code: 'RECEIVABLE_PAID_AT_INVALID' },
    });
  });

  it('cancels, toggles reminders, and hides other accounts and environments', async () => {
    const { charges, receivables, repo } = setup();
    const { charge } = await charges.create(DOC, TENANT, 'test', {
      pix: false,
    });
    expect(
      (await receivables.setRemind(charge.id, TENANT, 'test', true)).remind,
    ).toBe(true);
    for (const [tenant, env] of [
      [OTHER, 'test'],
      [TENANT, 'live'],
    ] as const)
      await expect(
        receivables.cancel(charge.id, tenant, env),
      ).rejects.toMatchObject({ response: { code: 'RECEIVABLE_NOT_FOUND' } });
    await receivables.cancel(charge.id, TENANT, 'test');
    expect(repo.rows[0].status).toBe('cancelled');
  });

  it('reads one receivable of the environment, behind the guard', async () => {
    const { charges, receivables } = setup();
    const { charge } = await charges.create(DOC, TENANT, 'test', {
      pix: false,
    });
    expect(await receivables.get(charge.id, TENANT, 'test')).toMatchObject({
      id: charge.id,
      amountCents: 15000,
      overdue: false,
    });
    for (const [tenant, env] of [
      [OTHER, 'test'],
      [TENANT, 'live'],
    ] as const)
      await expect(
        receivables.get(charge.id, tenant, env),
      ).rejects.toMatchObject({ response: { code: 'RECEIVABLE_NOT_FOUND' } });
    await expect(
      receivables.get(charge.id, TENANT, 'test', () => {
        throw new Error('denied');
      }),
    ).rejects.toThrow('denied');
  });

  it('needs a customer e-mail to turn reminders on', async () => {
    const { charges, receivables, doc } = setup();
    doc.customer = { name: 'Balcão', taxId: null, email: null };
    const { charge } = await charges.create(DOC, TENANT, 'test', {
      pix: false,
    });
    await expect(
      receivables.setRemind(charge.id, TENANT, 'test', true),
    ).rejects.toMatchObject({ response: { code: 'CUSTOMER_EMAIL_MISSING' } });
  });

  it('applies the per-type permission guard', async () => {
    const { charges, receivables } = setup();
    const { charge } = await charges.create(DOC, TENANT, 'test', {
      pix: false,
    });
    const guard = jest.fn(() => {
      throw new Error('denied');
    });
    await expect(
      receivables.cancel(charge.id, TENANT, 'test', guard),
    ).rejects.toThrow('denied');
    expect(guard).toHaveBeenCalledWith('nfe');
  });
});

describe('ReceivableRemindersService', () => {
  it('e-mails the customer once per stage, with the Pix while it is valid', async () => {
    const { accounts, charges, reminders, email, repo } = setup();
    await accounts.connect(TENANT, 'test', 'Q2xpZW50X0lkXzEyMzQ1Njc4OTA=');
    await charges.create(DOC, TENANT, 'test', { dueDays: 1, remind: true });
    email.enqueueNotice.mockClear();
    expect(await reminders.remindTenant(TENANT)).toBe(1);
    expect(await reminders.remindTenant(TENANT)).toBe(0);
    expect(repo.rows[0].reminderStage).toBe(1);
    const [to, message] = email.enqueueNotice.mock.calls[0] as unknown as [
      string,
      { subject: string; html: string; fromName?: string },
    ];
    expect(to).toBe('maria@example.com');
    expect(message.subject).toContain('NF-e 77');
    expect(message.html).toContain('000201');
    expect(message.fromName).toBe('Padaria Boa');
    expect(`${message.subject}${message.html}`).not.toMatch(/rg ?notas/i);
  });

  it('sends the overdue reminder without an expired Pix', async () => {
    const { charges, reminders, email, repo } = setup();
    await charges.create(DOC, TENANT, 'test', { remind: true, pix: false });
    repo.rows[0].dueDate = '2026-12-05';
    expect(await reminders.remindTenant(TENANT)).toBe(1);
    const [, message] = email.enqueueNotice.mock.calls[0] as unknown as [
      string,
      { html: string },
    ];
    expect(message.html).toContain('Padaria Boa');
    expect(repo.rows[0].reminderStage).toBe(3);
  });

  it('skips receivables without reminders, paid ones and cancelled notes', async () => {
    const { charges, reminders, email, repo, doc } = setup();
    await charges.create(DOC, TENANT, 'test', { pix: false, dueDays: 1 });
    expect(await reminders.remindTenant(TENANT)).toBe(0);
    repo.rows[0].remind = true;
    doc.status = 'cancelled';
    expect(await reminders.remindTenant(TENANT)).toBe(0);
    expect(email.enqueueNotice).not.toHaveBeenCalled();
    expect(repo.rows[0].reminderStage).toBe(0);
  });
});
