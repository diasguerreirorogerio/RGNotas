import { randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { noteChargeEmail } from '@/infra/external/email/email-templates';
import { EmailService } from '@/modules/email/application/email.service';
import { formatBrl } from '@/shared/utils/currency';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  BillableDocumentReader,
  NOTE_CHARGE_PREFIX,
  ReceivablesRepository,
  type BillableDocument,
  type PixAccount,
  type Receivable,
  type ReceivableDocumentType,
} from '../domain/receivable';
import { PixAccountService, hashToken } from './pix-account.service';
import { correlationIdOfEfiTxid } from './pix-gateway';

export const DOCUMENT_LABEL: Record<ReceivableDocumentType, string> = {
  nfse: 'NFS-e',
  nfe: 'NF-e',
  nfce: 'NFC-e',
};

/** Statuses of a note that can be charged: authorized (an NFC-e in contingency is valid too). */
const CHARGEABLE = new Set(['authorized', 'contingency_pending']);

export const DEFAULT_DUE_DAYS = 3;
export const MAX_DUE_DAYS = 30;

export interface CreatePixChargeInput {
  /** Days until it is due (1-30); the Pix expires at the end of that day. */
  dueDays?: number;
  /** Less than the note total (e.g. a down payment); the total when absent. */
  amountCents?: number;
  /** E-mail the charge to the customer: `true` uses the note's e-mail, a string sends to it. */
  sendEmail?: boolean;
  email?: string;
  /** `false`: only record what the note has to receive (no Pix, no Pix account needed). */
  pix?: boolean;
  /** E-mail the customer a day before, on the due day and 3 days after. */
  remind?: boolean;
}

export interface PixChargeView {
  id: string;
  documentType: ReceivableDocumentType;
  documentId: string;
  documentNumber: string | null;
  amountCents: number;
  dueDate: string;
  status: Receivable['status'];
  paidAt: string | null;
  paidVia: Receivable['paidVia'];
  customerName: string | null;
  customerEmail: string | null;
  pix: {
    brCode: string;
    qrCodeImage: string | null;
    paymentLink: string | null;
    expiresAt: string | null;
  } | null;
  remind: boolean;
  lastReminderAt: string | null;
  createdAt: string;
}

/** Throws when the caller may not act on this kind of note (the route checks per type). */
export type DocumentGuard = (type: ReceivableDocumentType) => void;
const anyDocument: DocumentGuard = () => undefined;

export interface WooviPixEvent {
  event?: string;
  evento?: string;
  charge?: { correlationID?: string; status?: string; paidAt?: string };
}

/** Efí's notice: the Pix received (also a test notice with no `pix` when the webhook is set). */
export interface EfiPixEvent {
  pix?: Array<{ txid?: string }>;
}

/** YYYY-MM-DD in São Paulo, `days` from now. */
export function dueDateFrom(now: Date, days: number): string {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
  }).format(now);
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Seconds until 23:59:59 of `dueDate` in São Paulo (UTC-3, no daylight saving since 2019). */
export function secondsUntilEndOf(dueDate: string, now: Date): number {
  const end = new Date(`${dueDate}T23:59:59-03:00`).getTime();
  return Math.max(60, Math.floor((end - now.getTime()) / 1000));
}

const brDate = (iso: string): string => iso.split('-').reverse().join('/');

function sameToken(sent: string, expectedHash: string): boolean {
  const a = Buffer.from(hashToken(sent));
  const b = Buffer.from(expectedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function toPixChargeView(r: Receivable): PixChargeView {
  return {
    id: r.id,
    documentType: r.documentType,
    documentId: r.documentId,
    documentNumber: r.documentNumber,
    amountCents: r.amountCents,
    dueDate: r.dueDate,
    status: r.status,
    paidAt: r.paidAt?.toISOString() ?? null,
    paidVia: r.paidVia,
    customerName: r.customerName,
    customerEmail: r.customerEmail,
    pix: r.pix
      ? {
          brCode: r.pix.brCode,
          qrCodeImage: r.pix.qrCodeImage,
          paymentLink: r.pix.paymentLink,
          expiresAt: r.pix.expiresAt?.toISOString() ?? null,
        }
      : null,
    remind: r.remind,
    lastReminderAt: r.lastReminderAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

/**
 * "Cobrar com Pix" on a note: a Woovi or Efí charge in the company's own account, for the note total
 * (or less), shown as QR Code / copia e cola, sent by e-mail or WhatsApp, and marked paid by the
 * webhook (or by asking the provider, when the webhook was missed).
 */
@Injectable()
export class PixChargeService {
  private readonly logger = new Logger(PixChargeService.name);

  constructor(
    private readonly repo: ReceivablesRepository,
    private readonly documents: BillableDocumentReader,
    private readonly accounts: PixAccountService,
    private readonly email: EmailService,
  ) {}

  /** The clock (tests replace it). */
  now(): Date {
    return new Date();
  }

  private async document(
    documentId: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    guard: DocumentGuard,
  ): Promise<BillableDocument> {
    const doc = await this.documents.find(documentId, tenantId, environment);
    if (!doc)
      throw new NotFoundException({
        code: 'INVOICE_NOT_FOUND',
        message: 'Invoice not found',
      });
    guard(doc.type);
    return doc;
  }

  async create(
    documentId: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    input: CreatePixChargeInput,
    guard: DocumentGuard = anyDocument,
  ): Promise<{
    charge: PixChargeView;
    created: boolean;
    emailQueued: boolean;
  }> {
    const doc = await this.document(documentId, tenantId, environment, guard);
    if (!CHARGEABLE.has(doc.status))
      throw new ConflictException({
        code: 'INVOICE_NOT_CHARGEABLE',
        message: 'Only an authorized note can be charged',
      });
    const recipient = this.recipientOf(doc, input);
    const existing = await this.repo.openFor(tenantId, doc.type, doc.id);
    if (existing) {
      const emailQueued = recipient
        ? await this.sendEmail(existing, doc, recipient)
        : false;
      return { charge: toPixChargeView(existing), created: false, emailQueued };
    }
    const withPix = input.pix !== false;
    if (!withPix && recipient)
      throw new BadRequestException({
        code: 'RECEIVABLE_EMAIL_NEEDS_PIX',
        message: 'Only a Pix charge can be e-mailed to the customer',
      });
    const client = withPix
      ? await this.accounts.clientFor(tenantId, environment)
      : null;
    if (withPix && !client)
      throw new ConflictException({
        code: 'PIX_ACCOUNT_MISSING',
        message:
          'Connect a Pix account (Woovi or Efí) in Settings → Recebimento por Pix first',
      });
    const amountCents = input.amountCents ?? doc.totalCents;
    if (
      !Number.isInteger(amountCents) ||
      amountCents < 1 ||
      amountCents > doc.totalCents
    )
      throw new BadRequestException({
        code: 'PIX_CHARGE_AMOUNT_INVALID',
        message: 'The amount must be between R$ 0,01 and the note total',
      });
    const dueDays = input.dueDays ?? DEFAULT_DUE_DAYS;
    if (!Number.isInteger(dueDays) || dueDays < 1 || dueDays > MAX_DUE_DAYS)
      throw new BadRequestException({
        code: 'PIX_CHARGE_DUE_INVALID',
        message: `The due date must be 1 to ${MAX_DUE_DAYS} days away`,
      });
    const now = this.now();
    const dueDate = dueDateFrom(now, dueDays);
    const expiresIn = secondsUntilEndOf(dueDate, now);
    const correlationID = `${NOTE_CHARGE_PREFIX}${randomUUID()}`;
    const label = `${DOCUMENT_LABEL[doc.type]}${doc.number ? ` ${doc.number}` : ''}`;
    const taxId = (doc.customer.taxId ?? '').replace(/\D/g, '');
    const charge = await client?.createCharge({
      correlationId: correlationID,
      amountCents,
      comment: `${label} - ${doc.companyName}`.slice(0, 140),
      expiresInSeconds: expiresIn,
      ...(doc.customer.name && (taxId.length === 11 || taxId.length === 14)
        ? {
            customer: {
              name: doc.customer.name.slice(0, 100),
              taxId,
              ...(doc.customer.email ? { email: doc.customer.email } : {}),
            },
          }
        : {}),
    });
    let receivable: Receivable;
    try {
      receivable = await this.repo.create({
        tenantId,
        environment,
        companyId: doc.companyId,
        documentType: doc.type,
        documentId: doc.id,
        documentNumber: doc.number,
        amountCents,
        dueDate,
        customerName: doc.customer.name,
        customerEmail: recipient ?? doc.customer.email,
        // Reminders need somewhere to go.
        remind: input.remind === true && !!(recipient ?? doc.customer.email),
        pix: charge
          ? {
              correlationId: correlationID,
              brCode: charge.brCode,
              qrCodeImage: charge.qrCodeImage,
              paymentLink: charge.paymentLink,
              expiresAt: new Date(now.getTime() + expiresIn * 1000),
            }
          : null,
      });
    } catch (error) {
      // Two clicks at once: the other request saved its charge first. Drop ours and use that one.
      const winner = await this.repo.openFor(tenantId, doc.type, doc.id);
      if (!winner) throw error;
      if (charge)
        await client?.deleteCharge(correlationID).catch(() => undefined);
      return {
        charge: toPixChargeView(winner),
        created: false,
        emailQueued: false,
      };
    }
    const emailQueued = recipient
      ? await this.sendEmail(receivable, doc, recipient)
      : false;
    return { charge: toPixChargeView(receivable), created: true, emailQueued };
  }

  /** The latest charge of a note; `refresh` asks the provider when it is still open (a missed webhook). */
  async get(
    documentId: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    refresh = false,
    guard: DocumentGuard = anyDocument,
  ): Promise<PixChargeView | null> {
    const doc = await this.document(documentId, tenantId, environment, guard);
    let receivable = await this.repo.latestFor(tenantId, doc.type, doc.id);
    if (!receivable) return null;
    if (refresh && receivable.status === 'open' && receivable.pix) {
      const client = await this.accounts.clientFor(tenantId, environment);
      // Best effort: a charge of an account replaced since then is not found any more.
      const remote = client
        ? await client
            .getCharge(receivable.pix.correlationId)
            .catch((error: unknown) => {
              this.logger.warn({
                event: 'pix_charge_refresh_failed',
                tenantId,
                reason: error instanceof Error ? error.message : 'unknown',
              });
              return null;
            })
        : null;
      if (remote?.paid && remote.paidCents >= receivable.amountCents) {
        await this.repo.markPaid(
          receivable.id,
          tenantId,
          remote.paidAt ?? this.now(),
          'pix',
        );
        receivable = (await this.repo.latestFor(tenantId, doc.type, doc.id))!;
      }
    }
    return toPixChargeView(receivable);
  }

  async cancel(
    documentId: string,
    tenantId: string,
    environment: ExecutionEnvironment,
    guard: DocumentGuard = anyDocument,
  ): Promise<void> {
    const doc = await this.document(documentId, tenantId, environment, guard);
    const receivable = await this.repo.openFor(tenantId, doc.type, doc.id);
    if (!receivable)
      throw new NotFoundException({
        code: 'PIX_CHARGE_NOT_FOUND',
        message: 'This note has no open charge',
      });
    await this.close(receivable, 'cancel');
  }

  /**
   * Cancels an open receivable, or marks it paid by hand ("recebi em dinheiro"). An open Pix charge
   * is removed at the provider first, so the customer cannot pay it afterwards; one already paid there wins.
   */
  async close(
    receivable: Receivable,
    action: 'cancel' | 'paid',
    paidAt?: Date,
  ): Promise<void> {
    const { tenantId, environment } = receivable;
    if (receivable.pix) {
      const client = await this.accounts.clientFor(tenantId, environment);
      if (client) {
        const remote = await client
          .getCharge(receivable.pix.correlationId)
          .catch(() => null);
        if (remote?.paid) {
          await this.repo.markPaid(
            receivable.id,
            tenantId,
            remote.paidAt ?? this.now(),
            'pix',
          );
          // Marking it paid by hand: it is paid, by Pix.
          if (action === 'paid') return;
          throw new ConflictException({
            code: 'PIX_CHARGE_ALREADY_PAID',
            message: 'The customer already paid this charge',
          });
        }
        await client
          .deleteCharge(receivable.pix.correlationId)
          .catch((error: unknown) =>
            this.logger.warn({
              event: 'pix_charge_delete_failed',
              tenantId,
              reason: error instanceof Error ? error.message : 'unknown',
            }),
          );
      }
    }
    const done =
      action === 'cancel'
        ? await this.repo.cancel(receivable.id, tenantId)
        : await this.repo.markPaid(
            receivable.id,
            tenantId,
            paidAt ?? this.now(),
            'manual',
          );
    if (!done)
      throw new ConflictException({
        code: 'RECEIVABLE_NOT_OPEN',
        message: 'This receivable is not open any more',
      });
  }

  /** `POST /webhooks/woovi-pix/:accountId`: Woovi says a charge was paid. */
  async handleWebhook(
    accountId: string,
    authorization: string | undefined,
    event: WooviPixEvent,
  ): Promise<{ received: true; marked: boolean }> {
    const account = await this.repo.pixAccountById(accountId);
    const sent = (authorization ?? '').replace(/^Bearer /i, '');
    if (
      !account ||
      account.provider !== 'woovi' ||
      !sent ||
      !sameToken(sent, account.webhookTokenHash)
    )
      throw new UnauthorizedException({
        code: 'PIX_WEBHOOK_INVALID',
        message: 'Invalid webhook token',
      });
    const correlationId = event.charge?.correlationID;
    if (!correlationId?.startsWith(NOTE_CHARGE_PREFIX))
      return { received: true, marked: false };
    const paidAt = event.charge?.paidAt ? new Date(event.charge.paidAt) : null;
    const marked = await this.confirm(
      account,
      correlationId,
      paidAt && !Number.isNaN(paidAt.getTime()) ? paidAt : null,
    );
    return { received: true, marked };
  }

  /** `POST /webhooks/efi-pix-account/:accountId/:token`: Efí says Pix were received. */
  async handleEfiWebhook(
    accountId: string,
    token: string,
    event: EfiPixEvent,
  ): Promise<{ received: true; marked: number }> {
    const account = await this.repo.pixAccountById(accountId);
    if (
      !account ||
      account.provider !== 'efi' ||
      !token ||
      !sameToken(token, account.webhookTokenHash)
    )
      throw new UnauthorizedException({
        code: 'PIX_WEBHOOK_INVALID',
        message: 'Invalid webhook token',
      });
    const ids = new Set(
      (Array.isArray(event.pix) ? event.pix : [])
        .map((p) => (typeof p?.txid === 'string' ? p.txid : ''))
        .map(correlationIdOfEfiTxid)
        .filter((id): id is string => !!id),
    );
    let marked = 0;
    for (const correlationId of [...ids].slice(0, 50))
      if (await this.confirm(account, correlationId, null)) marked++;
    return { received: true, marked };
  }

  /** The body is only a hint: the provider itself has to say the charge is paid. */
  private async confirm(
    account: PixAccount,
    correlationId: string,
    hintPaidAt: Date | null,
  ): Promise<boolean> {
    const receivable = await this.repo.byCorrelationId(correlationId);
    if (
      !receivable ||
      receivable.tenantId !== account.tenantId ||
      receivable.environment !== account.environment ||
      receivable.status !== 'open'
    )
      return false;
    const remote = await this.accounts
      .clientOf(account)
      .getCharge(correlationId);
    if (!remote.paid || remote.paidCents < receivable.amountCents) return false;
    return this.repo.markPaid(
      receivable.id,
      receivable.tenantId,
      remote.paidAt ?? hintPaidAt ?? this.now(),
      'pix',
    );
  }

  private recipientOf(
    doc: BillableDocument,
    input: CreatePixChargeInput,
  ): string | null {
    if (input.email) return input.email.trim().toLowerCase();
    if (!input.sendEmail) return null;
    if (!doc.customer.email)
      throw new BadRequestException({
        code: 'CUSTOMER_EMAIL_MISSING',
        message:
          'The note has no customer e-mail: inform one to send the charge',
      });
    return doc.customer.email;
  }

  private async sendEmail(
    receivable: Receivable,
    doc: BillableDocument,
    to: string,
  ): Promise<boolean> {
    if (!receivable.pix) return false;
    try {
      await this.email.enqueueNotice(
        to,
        noteChargeEmail({
          companyName: doc.companyName,
          customerName: doc.customer.name,
          documentLabel: `${DOCUMENT_LABEL[doc.type]}${doc.number ? ` ${doc.number}` : ''}`,
          amount: formatBrl(receivable.amountCents / 100),
          dueDate: brDate(receivable.dueDate),
          pixCode: receivable.pix.brCode,
          payUrl: receivable.pix.paymentLink,
          isTest: receivable.environment === 'test',
        }),
      );
      return true;
    } catch (error) {
      this.logger.warn({
        event: 'pix_charge_email_failed',
        tenantId: receivable.tenantId,
        reason: error instanceof Error ? error.message : 'unknown',
      });
      return false;
    }
  }
}
