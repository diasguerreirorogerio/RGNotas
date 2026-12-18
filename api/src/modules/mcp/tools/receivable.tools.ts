import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { AuthContext } from '@/modules/auth/auth-context';
import type { TenantPermission } from '@/modules/auth/domain/permission';
import { executionEnvironment } from '@/modules/auth/execution-environment.guard';
import { formatBrl } from '@/shared/utils/currency';
import type {
  DocumentGuard,
  PixChargeService,
  PixChargeView,
} from '@/modules/receivables/application/pix-charge.service';
import type {
  ReceivableView,
  ReceivablesService,
} from '@/modules/receivables/application/receivables.service';
import { missingMemberPermissionMessage } from '../mcp-client-policy';
import {
  PixChargeCreateInput,
  ReceivableCancelInput,
  ReceivableMarkPaidInput,
  ReceivablesListInput,
} from '../dto/tool-input.dto';
import { CONFIRM_NOTE, CONFIRM_PROPERTY, previewResult } from './confirmation';
import { describeHttpError } from './nfe-access';
import { invalidInput } from './tool-input-errors';

/** Checks the member's live role (McpNfe.requirePermission): throws when it lacks the permission. */
export interface PermissionCheck {
  requirePermission(
    ctx: AuthContext,
    permission: TenantPermission,
  ): Promise<void>;
}

const ISSUE = {
  nfse: 'nfse.invoices.issue',
  nfe: 'nfe.documents.issue',
} as const;

/**
 * The same per-type rule as the dashboard routes: an NFS-e receivable needs the NFS-e permission,
 * an NF-e or NFC-e one the NF-e permission. The tool itself only asks for one of the two.
 */
async function documentGuard(
  check: PermissionCheck,
  ctx: AuthContext,
  gate: { nfse: TenantPermission; nfe: TenantPermission },
): Promise<DocumentGuard> {
  const holds = (permission: TenantPermission) =>
    check.requirePermission(ctx, permission).then(
      () => true,
      () => false,
    );
  const [nfse, nfe] = await Promise.all([holds(gate.nfse), holds(gate.nfe)]);
  return (type) => {
    const allowed = type === 'nfse' ? nfse : nfe;
    if (!allowed)
      throw new Error(
        missingMemberPermissionMessage(type === 'nfse' ? gate.nfse : gate.nfe),
      );
  };
}

async function parse<T extends object>(
  cls: new () => T,
  raw: unknown,
): Promise<T> {
  const params = plainToInstance(cls, (raw ?? {}) as Record<string, unknown>);
  const errors = await validate(params);
  if (errors.length > 0) throw invalidInput(errors);
  return params;
}

async function readable<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw describeHttpError(error);
  }
}

const money = (cents: number) => formatBrl(cents / 100);

/** What an agent needs of a receivable, in the tools' snake_case. */
export function toPublicReceivable(view: PixChargeView | ReceivableView) {
  return {
    id: view.id,
    invoice_type: view.documentType,
    invoice_id: view.documentId,
    invoice_number: view.documentNumber,
    ...('companyId' in view ? { company_id: view.companyId } : {}),
    amount_cents: view.amountCents,
    amount: money(view.amountCents),
    due_date: view.dueDate,
    status: view.status,
    ...('overdue' in view ? { overdue: view.overdue } : {}),
    paid_at: view.paidAt,
    paid_via: view.paidVia,
    customer_name: view.customerName,
    customer_email: view.customerEmail,
    pix: view.pix
      ? {
          br_code: view.pix.brCode,
          payment_link: view.pix.paymentLink,
          expires_at: view.pix.expiresAt,
        }
      : null,
    billet: view.billet
      ? {
          barcode: view.billet.barcode,
          link: view.billet.link,
          pdf_url: view.billet.pdfUrl,
        }
      : null,
    remind: view.remind,
  };
}

const summaryItem = (item: { count: number; cents: number }) => ({
  count: item.count,
  amount_cents: item.cents,
  amount: money(item.cents),
});

export const RECEIVABLES_LIST_TOOL = {
  name: 'receivables_list',
  description:
    'Contas a receber: what the notes (NFS-e, NF-e, NFC-e) still have to receive and what was received, with a summary (open, overdue, due in the next 7 days, paid this month). Each item has the amount, the due date, the status (open, paid, cancelled), "overdue" when open past the due date, the customer and, for a Pix charge, the copy-and-paste code (br_code) and the payment link. Use it to answer "who still owes me?" or "what comes in this week?". Amounts are in cents and also formatted in reais.',
  inputSchema: {
    type: 'object',
    properties: {
      filter: {
        type: 'string',
        enum: ['open', 'overdue', 'paid', 'cancelled', 'all'],
        default: 'open',
      },
      company_id: { type: 'string', description: 'Only this company (UUID)' },
      search: {
        type: 'string',
        description: 'Customer name, e-mail or note number',
      },
      limit: { type: 'number', default: 50, minimum: 1, maximum: 200 },
      offset: { type: 'number', default: 0, minimum: 0 },
    },
  },
} as const;

export const PIX_CHARGE_CREATE_TOOL = {
  name: 'pix_charge_create',
  description: `Charge an authorized note (NFS-e, NF-e or NFC-e) by Pix in the company's own Woovi or Efí account (Settings → Recebimento por Pix), or with pix: false only record what the note has to receive (paid some other way). Returns the copy-and-paste code (br_code) and the payment link to show or send to the customer. A note with an open charge returns that same charge (created: false). Due in due_days (1 to 30, default 3); amount_cents only for less than the note total (a down payment). send_email or email e-mails the charge to the customer, and remind e-mails a reminder a day before, on the due day and 3 days after. Answers PIX_ACCOUNT_MISSING when the company has no Pix account.${CONFIRM_NOTE.replace(' Without', ' When it would e-mail the customer, without')}`,
  inputSchema: {
    type: 'object',
    properties: {
      invoice_id: { type: 'string', description: 'UUID of the note' },
      due_days: { type: 'number', minimum: 1, maximum: 30, default: 3 },
      amount_cents: {
        type: 'number',
        minimum: 1,
        description: 'Less than the note total; the total when absent',
      },
      send_email: {
        type: 'boolean',
        description: "E-mail the charge to the note's customer e-mail",
      },
      email: {
        type: 'string',
        description: 'E-mail the charge to this address instead',
      },
      remind: {
        type: 'boolean',
        description: 'E-mail reminders before and after the due date',
      },
      pix: {
        type: 'boolean',
        default: true,
        description: 'false: only record the receivable, with no Pix',
      },
      confirm: CONFIRM_PROPERTY,
    },
    required: ['invoice_id'],
  },
} as const;

export const RECEIVABLE_MARK_PAID_TOOL = {
  name: 'receivable_mark_paid',
  description:
    'Mark a receivable as received outside the Pix (cash, transfer, card, boleto), like "Recebi" in Contas a receber. A Pix charge that is still open is closed at the provider, so the customer can no longer pay it. paid_at is the day it was received (YYYY-MM-DD, default now; never in the future). A Pix paid through RGNotas is marked by itself: do not use this for it.',
  inputSchema: {
    type: 'object',
    properties: {
      receivable_id: {
        type: 'string',
        description: 'UUID of the receivable, from receivables_list',
      },
      paid_at: { type: 'string', description: 'YYYY-MM-DD' },
    },
    required: ['receivable_id'],
  },
} as const;

export const RECEIVABLE_CANCEL_TOOL = {
  name: 'receivable_cancel',
  description: `Cancel a receivable: it leaves Contas a receber, its reminders stop and an open Pix charge is deleted at the provider, so the customer can no longer pay it. The note itself is not touched.${CONFIRM_NOTE}`,
  inputSchema: {
    type: 'object',
    properties: {
      receivable_id: {
        type: 'string',
        description: 'UUID of the receivable, from receivables_list',
      },
      confirm: CONFIRM_PROPERTY,
    },
    required: ['receivable_id'],
  },
} as const;

export function createReceivablesListHandler(
  receivables: Pick<ReceivablesService, 'list'>,
) {
  return async function receivablesListHandler(raw: unknown, ctx: AuthContext) {
    const params = await parse(ReceivablesListInput, raw);
    const list = await readable(() =>
      receivables.list(ctx.activeTenantId, executionEnvironment(ctx), {
        filter: params.filter,
        companyId: params.company_id,
        search: params.search,
        limit: params.limit,
        offset: params.offset,
      }),
    );
    return {
      today: list.today,
      total: list.total,
      summary: {
        open: summaryItem(list.summary.open),
        overdue: summaryItem(list.summary.overdue),
        due_next_7_days: summaryItem(list.summary.dueSoon),
        paid_this_month: summaryItem(list.summary.paidThisMonth),
      },
      receivables: list.items.map(toPublicReceivable),
    };
  };
}

export function createPixChargeCreateHandler(
  charges: Pick<PixChargeService, 'create'>,
  check: PermissionCheck,
) {
  return async function pixChargeCreateHandler(raw: unknown, ctx: AuthContext) {
    const params = await parse(PixChargeCreateInput, raw);
    const emails = params.send_email === true || !!params.email;
    if (emails && params.confirm !== true)
      return previewResult({
        invoice_id: params.invoice_id,
        e_mail_to: params.email ?? "the note's customer e-mail",
        due_days: params.due_days ?? 3,
        amount_cents: params.amount_cents ?? 'the note total',
        reminders: params.remind === true,
        effect:
          'Creates the Pix charge (or reuses the open one) and e-mails it to the customer.',
      });
    const guard = await documentGuard(check, ctx, ISSUE);
    const result = await readable(() =>
      charges.create(
        params.invoice_id,
        ctx.activeTenantId,
        executionEnvironment(ctx),
        {
          dueDays: params.due_days,
          amountCents: params.amount_cents,
          sendEmail: params.send_email,
          email: params.email,
          remind: params.remind,
          pix: params.pix,
        },
        guard,
      ),
    );
    return {
      created: result.created,
      email_queued: result.emailQueued,
      receivable: toPublicReceivable(result.charge),
    };
  };
}

export function createReceivableMarkPaidHandler(
  receivables: Pick<ReceivablesService, 'markPaid'>,
  check: PermissionCheck,
) {
  return async function receivableMarkPaidHandler(
    raw: unknown,
    ctx: AuthContext,
  ) {
    const params = await parse(ReceivableMarkPaidInput, raw);
    const guard = await documentGuard(check, ctx, ISSUE);
    const view = await readable(() =>
      receivables.markPaid(
        params.receivable_id,
        ctx.activeTenantId,
        executionEnvironment(ctx),
        params.paid_at,
        guard,
      ),
    );
    return { receivable: toPublicReceivable(view) };
  };
}

export function createReceivableCancelHandler(
  receivables: Pick<ReceivablesService, 'cancel' | 'get'>,
  check: PermissionCheck,
) {
  return async function receivableCancelHandler(
    raw: unknown,
    ctx: AuthContext,
  ) {
    const params = await parse(ReceivableCancelInput, raw);
    const guard = await documentGuard(check, ctx, ISSUE);
    if (params.confirm !== true) {
      const view = await readable(() =>
        receivables.get(
          params.receivable_id,
          ctx.activeTenantId,
          executionEnvironment(ctx),
          guard,
        ),
      );
      return previewResult({
        receivable: toPublicReceivable(view),
        effect:
          'Cancels the receivable and deletes its open Pix charge at the provider; the note is not touched.',
      });
    }
    await readable(() =>
      receivables.cancel(
        params.receivable_id,
        ctx.activeTenantId,
        executionEnvironment(ctx),
        guard,
      ),
    );
    return { receivable_id: params.receivable_id, cancelled: true };
  };
}
