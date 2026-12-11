export type PaymentIntentKind = 'plan' | 'avulso';
export type PaymentIntentStatus =
  | 'pending'
  | 'authorized'
  | 'paid'
  | 'expired'
  | 'mismatch'
  | 'rejected'
  | 'cancelled'
  /** Paid, then returned to the buyer in full (Stripe refund). */
  | 'refunded'
  /** Paid, then contested with the card issuer (Stripe dispute). */
  | 'disputed';

/** `pix_key`: a static QR on the platform admin's own key, confirmed by hand or by statement. */
export type PaymentProvider = 'woovi' | 'stripe' | 'pix_key' | 'efi';

export interface PaymentIntent {
  id: string;
  tenantId: string;
  kind: PaymentIntentKind;
  planSlug: string | null;
  cycle: 'monthly' | 'annual' | null;
  units: number | null;
  amountCents: number;
  provider: PaymentProvider;
  /** Woovi correlationID; for `pix_key`, the txid printed in the static QR. */
  providerRef: string;
  idempotencyKey: string | null;
  status: PaymentIntentStatus;
  expiresAt: Date | null;
  paidAt: Date | null;
  /** What the customer needs to pay; replayed on an idempotent retry. */
  checkout: PixCheckout | null;
  /** Coupon used on this plan payment (Admin → Cupons); recorded as used once it is paid. */
  couponId?: string | null;
  /** What the coupon took off; `amountCents` is already the discounted charge. */
  discountCents?: number | null;
  createdAt: Date;
}

export interface PixCheckout {
  /** 'card' for Stripe sessions: only paymentLinkUrl is meaningful then. */
  method: 'pix' | 'card';
  brCode: string | null;
  qrCodeImage: string | null;
  paymentLinkUrl: string;
  expiresAt: string | null;
  /** Provider's own id for the contract (Woovi globalID), used to cancel it. */
  providerId?: string | null;
  /** Our payment id, so the screen can ask whether this very payment was confirmed. */
  paymentId?: string;
  /** A static Pix (`pix_key`): no provider confirms it, so it can take until the admin checks. */
  static?: boolean;
  /** Identifier printed in the static QR. */
  txid?: string;
  /** What the static QR charges: the price minus a few identifying cents. */
  amountCents?: number;
  /** The bank statement entry that settled a static Pix (so it is never used twice). */
  statementRef?: string | null;
}

export abstract class PaymentIntentStore {
  abstract findByKey(
    tenantId: string,
    idempotencyKey: string,
  ): Promise<PaymentIntent | null>;
  /** One payment of this tenant (null for another tenant's id). */
  abstract findById(
    tenantId: string,
    id: string,
  ): Promise<PaymentIntent | null>;
  abstract findByRef(
    provider: string,
    providerRef: string,
  ): Promise<PaymentIntent | null>;
  /** The tenant's Pix Automático contracts that can still charge (waiting authorization, or active), newest first. */
  abstract findLiveSubscriptions(tenantId: string): Promise<PaymentIntent[]>;
  /** Paid payments of the tenant, newest first. */
  abstract listPaid(tenantId: string, limit: number): Promise<PaymentIntent[]>;
  /** Throws an error with code '23505' on a duplicate (provider, providerRef). */
  abstract insert(intent: PaymentIntent): Promise<void>;
  /** Atomic pending/authorized/expired -> paid (a correct late payment is honored). False if already paid. */
  abstract markPaid(
    id: string,
    paidAt: Date,
    checkout?: PixCheckout | null,
  ): Promise<boolean>;
  /** Any tenant's payment by id (platform admin review only). */
  abstract findAnyById(id: string): Promise<PaymentIntent | null>;
  /** Payments of one provider across tenants, newest first (platform admin review only). */
  abstract listByProvider(
    provider: PaymentProvider,
    statuses: PaymentIntentStatus[],
    since: Date,
    limit: number,
  ): Promise<PaymentIntent[]>;
  abstract setStatus(
    id: string,
    status: PaymentIntentStatus,
    onlyFrom?: PaymentIntentStatus[],
  ): Promise<void>;
}
