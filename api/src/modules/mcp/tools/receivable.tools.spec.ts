import 'reflect-metadata';
import { ConflictException } from '@nestjs/common';
import type { AuthContext } from '@/modules/auth/auth-context';
import type { TenantPermission } from '@/modules/auth/domain/permission';
import type { DocumentGuard } from '@/modules/receivables/application/pix-charge.service';
import type { ReceivableView } from '@/modules/receivables/application/receivables.service';
import { missingMemberPermissionMessage } from '../mcp-client-policy';
import {
  createPixChargeCreateHandler,
  createReceivableCancelHandler,
  createReceivableMarkPaidHandler,
  createReceivablesListHandler,
  toPublicReceivable,
  type PermissionCheck,
} from './receivable.tools';

const TENANT = '11111111-1111-4111-8111-111111111111';
const INVOICE = '22222222-2222-4222-8222-222222222222';
const RECEIVABLE = '33333333-3333-4333-8333-333333333333';
const ctx = (environment: 'test' | 'live' = 'live') =>
  ({
    activeTenantId: TENANT,
    executionEnvironment: environment,
  }) as AuthContext;

const view = (extra: Partial<ReceivableView> = {}): ReceivableView => ({
  id: RECEIVABLE,
  companyId: '44444444-4444-4444-8444-444444444444',
  documentType: 'nfse',
  documentId: INVOICE,
  documentNumber: '57',
  amountCents: 125050,
  dueDate: '2026-12-20',
  status: 'open',
  paidAt: null,
  paidVia: null,
  customerName: 'Maria Silva',
  customerEmail: 'maria@example.com',
  pix: {
    brCode: '00020101021226...6304ABCD',
    qrCodeImage: 'https://pix.example/qr.png',
    paymentLink: 'https://pix.example/pay/abc',
    expiresAt: '2026-12-21T02:59:59.000Z',
  },
  billet: null,
  remind: true,
  lastReminderAt: null,
  createdAt: '2026-12-17T12:00:00.000Z',
  overdue: false,
  ...extra,
});

/** A member that holds only these permissions. */
const member = (...held: TenantPermission[]): PermissionCheck => ({
  requirePermission: (_ctx, permission) =>
    held.includes(permission)
      ? Promise.resolve()
      : Promise.reject(new Error(missingMemberPermissionMessage(permission))),
});
const everyone = member(
  'nfse.invoices.issue',
  'nfe.documents.issue',
  'nfse.invoices.view',
  'nfe.documents.view',
);

describe('toPublicReceivable', () => {
  it('keeps what an agent needs, in reais too, and no tenant or QR image', () => {
    const shape = toPublicReceivable(view());
    expect(shape).toMatchObject({
      id: RECEIVABLE,
      invoice_type: 'nfse',
      invoice_id: INVOICE,
      invoice_number: '57',
      amount_cents: 125050,
      amount: 'R$ 1.250,50',
      due_date: '2026-12-20',
      status: 'open',
      overdue: false,
      pix: {
        br_code: '00020101021226...6304ABCD',
        payment_link: 'https://pix.example/pay/abc',
      },
    });
    const text = JSON.stringify(shape);
    expect(text).not.toContain(TENANT);
    expect(text).not.toContain('qr.png');
  });
});

describe('receivables_list', () => {
  it('lists the environment of the connection, with the summary', async () => {
    const list = jest.fn().mockResolvedValue({
      items: [view({ overdue: true, dueDate: '2026-12-10' })],
      total: 1,
      today: '2026-12-17',
      summary: {
        open: { count: 3, cents: 300000 },
        overdue: { count: 1, cents: 125050 },
        dueSoon: { count: 2, cents: 174950 },
        paidThisMonth: { count: 5, cents: 1000000 },
      },
    });
    const result = await createReceivablesListHandler({ list })(
      { filter: 'overdue', search: 'Maria', limit: 10 },
      ctx('test'),
    );
    expect(list).toHaveBeenCalledWith(TENANT, 'test', {
      filter: 'overdue',
      companyId: undefined,
      search: 'Maria',
      limit: 10,
      offset: undefined,
    });
    expect(result.summary.overdue).toEqual({
      count: 1,
      amount_cents: 125050,
      amount: 'R$ 1.250,50',
    });
    expect(result.summary.due_next_7_days.count).toBe(2);
    expect(result.receivables[0]).toMatchObject({ overdue: true });
  });

  it('refuses an unknown filter before reading anything', async () => {
    const list = jest.fn();
    await expect(
      createReceivablesListHandler({ list })({ filter: 'late' }, ctx()),
    ).rejects.toThrow(/Invalid input: filter/);
    expect(list).not.toHaveBeenCalled();
  });
});

describe('pix_charge_create', () => {
  function build(check: PermissionCheck = everyone) {
    let guard: DocumentGuard | undefined;
    const create = jest.fn(
      (
        _doc: string,
        _tenant: string,
        _env: string,
        _input: unknown,
        g: DocumentGuard,
      ) => {
        guard = g;
        g('nfse');
        return Promise.resolve({
          charge: view(),
          created: true,
          emailQueued: false,
        });
      },
    );
    return {
      create,
      guard: () => guard!,
      handler: createPixChargeCreateHandler({ create }, check),
    };
  }

  it('creates the charge and returns the copy-and-paste code', async () => {
    const { create, handler } = build();
    const result = await handler(
      { invoice_id: INVOICE, due_days: 5, remind: true },
      ctx(),
    );
    expect(create).toHaveBeenCalledWith(
      INVOICE,
      TENANT,
      'live',
      expect.objectContaining({ dueDays: 5, remind: true }),
      expect.any(Function),
    );
    expect(result).toMatchObject({
      created: true,
      email_queued: false,
      receivable: { pix: { br_code: '00020101021226...6304ABCD' } },
    });
  });

  it('only previews when it would e-mail the customer without confirm', async () => {
    const { create, handler } = build();
    const preview = await handler(
      { invoice_id: INVOICE, email: 'cliente@example.com' },
      ctx(),
    );
    expect(preview).toMatchObject({
      status: 'preview',
      done: false,
      preview: { e_mail_to: 'cliente@example.com' },
    });
    expect(create).not.toHaveBeenCalled();
    await handler(
      { invoice_id: INVOICE, send_email: true, confirm: true },
      ctx(),
    );
    expect(create).toHaveBeenCalledWith(
      INVOICE,
      TENANT,
      'live',
      expect.objectContaining({ sendEmail: true }),
      expect.any(Function),
    );
  });

  it('a member with only the NF-e permission cannot charge an NFS-e', async () => {
    const { handler, guard } = build(member('nfe.documents.issue'));
    await expect(handler({ invoice_id: INVOICE }, ctx())).rejects.toThrow(
      missingMemberPermissionMessage('nfse.invoices.issue'),
    );
    expect(() => guard()('nfe')).not.toThrow();
  });

  it('turns the API error into a message the agent can act on', async () => {
    const create = jest.fn().mockRejectedValue(
      new ConflictException({
        code: 'PIX_ACCOUNT_MISSING',
        message: 'Connect a Pix account first',
      }),
    );
    await expect(
      createPixChargeCreateHandler({ create }, everyone)(
        { invoice_id: INVOICE },
        ctx(),
      ),
    ).rejects.toThrow('PIX_ACCOUNT_MISSING: Connect a Pix account first');
  });
});

describe('receivable_mark_paid', () => {
  it('records the day it was received', async () => {
    const markPaid = jest
      .fn()
      .mockResolvedValue(
        view({ status: 'paid', paidAt: '2026-12-16T15:00:00.000Z' }),
      );
    const result = await createReceivableMarkPaidHandler(
      { markPaid },
      everyone,
    )({ receivable_id: RECEIVABLE, paid_at: '2026-12-16' }, ctx());
    expect(markPaid).toHaveBeenCalledWith(
      RECEIVABLE,
      TENANT,
      'live',
      '2026-12-16',
      expect.any(Function),
    );
    expect(result.receivable.status).toBe('paid');
  });

  it('refuses an id that is not a UUID', async () => {
    const markPaid = jest.fn();
    await expect(
      createReceivableMarkPaidHandler({ markPaid }, everyone)(
        { receivable_id: '57' },
        ctx(),
      ),
    ).rejects.toThrow(/receivable_id/);
    expect(markPaid).not.toHaveBeenCalled();
  });
});

describe('receivable_cancel', () => {
  it('previews the receivable first and cancels only with confirm', async () => {
    const get = jest.fn().mockResolvedValue(view());
    const cancel = jest.fn().mockResolvedValue(undefined);
    const handler = createReceivableCancelHandler({ get, cancel }, everyone);

    const preview = await handler({ receivable_id: RECEIVABLE }, ctx());
    expect(preview).toMatchObject({
      status: 'preview',
      preview: {
        receivable: { customer_name: 'Maria Silva', amount: 'R$ 1.250,50' },
      },
    });
    expect(cancel).not.toHaveBeenCalled();

    const done = await handler(
      { receivable_id: RECEIVABLE, confirm: true },
      ctx('test'),
    );
    expect(cancel).toHaveBeenCalledWith(
      RECEIVABLE,
      TENANT,
      'test',
      expect.any(Function),
    );
    expect(done).toEqual({ receivable_id: RECEIVABLE, cancelled: true });
  });
});
