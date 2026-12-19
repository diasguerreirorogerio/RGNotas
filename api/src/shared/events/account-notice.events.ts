export const ACCOUNT_NOTICE = 'account.notice';

/** Something the workspace's admins should hear about by e-mail. Live only: callers never publish test activity. */
export type AccountNotice =
  | { kind: 'credits-added'; units: number }
  | {
      kind: 'invoice-rejected';
      invoiceId: string;
      reason: string;
      /** Our own code or the Receita's (E0120 and the like), when the invoice has one. */
      errorCode?: string | null;
    }
  | { kind: 'api-key-created'; name: string }
  | { kind: 'mcp-connected'; clientName: string }
  | { kind: 'credits-exhausted' }
  // A webhook delivery gave up after every retry. Never carries the url, secret or body.
  | {
      kind: 'webhook-delivery-failed';
      webhookConfigId: string;
      eventType: string;
    }
  // A sale from a payment platform could not become an invoice and waits for the client.
  | {
      kind: 'integration-sale-needs-attention';
      operationId: string;
      connectionId: string;
      provider: string;
      amountCents: number;
      paidAt: Date;
      buyerName: string | null;
      /** A BlockReason code. */
      reason: string;
      /** Sales of the workspace waiting right now, this one included. */
      pendingCount: number;
    }
  | { kind: 'payment-failed' }
  | { kind: 'pix-expired' }
  // A plan given at no charge ends soon: 7 days and 1 day before. `plan` is its display name.
  | { kind: 'plan-grant-ending'; plan: string; until: Date; stage: 7 | 1 }
  | { kind: 'payment-mismatch' }
  | { kind: 'subscription-canceled' }
  | {
      kind: 'member-invited';
      email: string;
      /** The invitee's name, as the admin typed it. */
      name: string;
      role: string;
      /** Single-use secret for the accept link. Lives only in this in-process event. */
      token: string;
      inviterName?: string;
    }
  | { kind: 'member-joined'; name: string; email: string; role: string }
  | {
      kind: 'accountant-package-failed';
      companyId: string;
      companyName: string;
      /** YYYY-MM */
      month: string;
    }
  | {
      kind: 'accountant-package-empty';
      companyId: string;
      companyName: string;
      /** YYYY-MM */
      month: string;
    }
  | {
      kind: 'accountant-package-too-large';
      companyId: string;
      companyName: string;
      /** YYYY-MM */
      month: string;
      count: number;
      limit: number;
    }
  | {
      kind: 'certificate-expiring';
      companyId: string;
      companyName: string;
      /** 30, 15 or 7 days left, or 0 once it has expired. */
      stage: 30 | 15 | 7 | 0;
      validUntil: Date;
    }
  // What the national portal registered about an invoice after it was authorized.
  | {
      kind: 'invoice-cancelled-on-portal';
      invoiceId: string;
      nfseNumber: number | null;
      reason: string | null;
    }
  | {
      kind: 'invoice-rejected-by-taker';
      invoiceId: string;
      nfseNumber: number | null;
      reason: string | null;
    }
  // An NFC-e issued off-line is 20 hours old and was not transmitted yet (the limit is 24 hours).
  | {
      kind: 'nfce-contingency-deadline';
      documentId: string;
      number: number | null;
      deadlineAt: Date;
    }
  // Daily summary of the events of a company's notes, for companies that turned it on.
  | {
      kind: 'fiscal-events-digest';
      companyId: string;
      companyName: string;
      /** YYYY-MM-DD, São Paulo: the day the summary is about to be sent. */
      day: string;
      cancelledPurchases: ReadonlyArray<{
        number: string | null;
        supplier: string | null;
      }>;
      correctedPurchases: number;
      deadlineSoon: number;
      rejectedIssued: number;
      searchStopped: boolean;
    }
  | {
      kind: 'invoice-blocked-on-portal';
      invoiceId: string;
      nfseNumber: number | null;
    };

export type AccountNoticeEvent = {
  name: typeof ACCOUNT_NOTICE;
  tenantId: string;
  notice: AccountNotice;
};

export function accountNotice(
  tenantId: string,
  notice: AccountNotice,
): AccountNoticeEvent {
  return { name: ACCOUNT_NOTICE, tenantId, notice };
}
