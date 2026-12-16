/** HTTP contract of the platform admin (mirrored in web/lib/platform-admin.ts). */
import type { PaymentSettingsView } from '@/modules/payment-settings/application/payment-settings.service';

export type Win = {
  authorized: number;
  rejected: number;
  rejectionRate: number | null;
};
export type Windows = { today: Win; d7: Win; d30: Win };
export type Rev = {
  subscriptionCents: number;
  avulsoCents: number;
  totalCents: number;
};

export type PlatformOverview = {
  users: { total: number; new7d: number; new30d: number };
  invoices: { live: Windows; test: Windows };
  revenue: { d7: Rev; d30: Rev; stripeRecordedSince: string | null };
  adminGrants: { units7d: number; units30d: number };
};

/** Admin → Visão geral → Números do negócio. */
export type PlatformBusinessMetrics = {
  subscriptions: {
    /** Monthly recurring revenue of the paying accounts (annual plans divided by 12). */
    mrrCents: number;
    paying: number;
    averageTicketCents: number | null;
    /** Paid period ended this month (São Paulo) and was not renewed. */
    lapsedThisMonth: number;
    /** Still paid, but asked to stop at the end of the period. */
    cancellingAtPeriodEnd: number;
  };
  /** Signups of the last `days` days and how far each got. */
  funnel: {
    days: number;
    signups: number;
    withCompany: number;
    withCertificate: number;
    withInvoice: number;
    paid: number;
  };
  coupons: {
    days: number;
    redemptions: number;
    discountCents: number;
    top: { code: string; redemptions: number; discountCents: number }[];
  };
  /** Oldest first; `month` is YYYY-MM in São Paulo time. */
  months: {
    month: string;
    signups: number;
    revenueCents: number;
    liveInvoices: number;
  }[];
};

export type PlatformUserRow = {
  id: string;
  email: string;
  name: string;
  /** Workspace the row's balance and plan come from; null when the user has none. */
  tenantId: string | null;
  createdAt: string;
  planSlug: string | null;
  liveInvoicesThisMonth: number;
  avulsoBalance: number;
  companiesCount: number;
  lastActivityAt: string | null;
  /** The workspace is suspended (Admin → Usuários). */
  suspended: boolean;
};

export type PlatformUserDetail = {
  user: {
    id: string;
    email: string;
    name: string;
    emailVerifiedAt: string | null;
    createdAt: string;
    lastLoginAt: string | null;
    /** "Excluir conta (LGPD)": when the person's data was erased; null otherwise. */
    deletedAt: string | null;
    /** When the person turned on the two-step verification; null while it is off. */
    twoFactorEnabledAt: string | null;
  };
  workspaces: {
    tenantId: string;
    role: string;
    isOwn: boolean;
    plan: { slug: string; name: string } | null;
    /** Plan granted without a charge; null when the account has none (or it ended). */
    complimentary: { since: string; until: string | null } | null;
    usage: {
      included: number;
      authorized: number;
      reserved: number;
      periodEnd: string;
    } | null;
    avulsoBalance: number;
    companies: {
      id: string;
      taxId: string;
      legalName: string;
      municipalityCode: string;
      environment: string;
      certificateValidUntil: string | null;
    }[];
    recentInvoices: {
      id: string;
      status: string;
      amount: number;
      environment: string;
      lastErrorCode: string | null;
      createdAt: string;
    }[];
    credits: {
      id: string;
      type: string;
      source: string | null;
      amount: number;
      description: string | null;
      createdAt: string;
    }[];
    payments: {
      id: string;
      kind: string;
      provider: string;
      amountCents: number;
      status: string;
      paidAt: string | null;
    }[];
    apiKeys: {
      id: string;
      name: string;
      keyPrefix: string;
      environment: string;
      lastUsedAt: string | null;
    }[];
    mcpConnections: {
      id: string;
      clientName: string;
      lastUsedAt: string | null;
    }[];
    /** Suspended in Admin → Usuários: the account is blocked. Null when active. */
    suspension: { since: string; reason: string | null } | null;
    /** NF-e and NFC-e released in production for the account (Admin → Contas), or null. */
    nfeLiveEnabledAt: string | null;
    /** Internal notes of the team about the account, newest first (never shown to it). */
    notes: PlatformAccountNote[];
  }[];
};

export type PlatformAccountNote = {
  id: string;
  authorEmail: string;
  body: string;
  createdAt: string;
};

export type PlatformAttention = {
  staleInvoices: {
    invoiceId: string;
    tenantId: string;
    userId: string;
    status: string;
    updatedAt: string;
  }[];
  expiringCertificates: {
    companyId: string;
    tenantId: string;
    userId: string;
    taxId: string;
    validUntil: string;
  }[];
  failingWebhooks: {
    tenantId: string;
    userId: string;
    failedCount24h: number;
    lastFailureAt: string;
  }[];
  failedPayments: {
    tenantId: string;
    userId: string;
    source: 'intent' | 'subscription';
    status: string;
    at: string;
  }[];
};

/**
 * Where an unpaid plan stands (Admin → Inadimplência): still in the grace, paused (the suspension
 * comes on `suspendDate`), warned (it comes in a few days), given more days by the platform admin,
 * suspended for nonpayment, or overdue without an automatic suspension (turned off, or the bill
 * is older than the suspension window).
 */
export type PlatformNonpaymentStage =
  'grace' | 'paused' | 'warning' | 'on_hold' | 'suspended' | 'overdue';

export type PlatformNonpaymentAccount = {
  tenantId: string;
  userId: string;
  email: string | null;
  plan: string | null;
  planName: string | null;
  /** End of the paid period (the bill's due date). */
  paidUntil: string | null;
  daysLate: number;
  stage: PlatformNonpaymentStage;
  /** Day the account is (or would have been) suspended, YYYY-MM-DD in São Paulo. */
  suspendDate: string | null;
  suspendedAt: string | null;
  /** Last day of the extra days the platform admin gave, YYYY-MM-DD. */
  holdUntil: string | null;
  /** The renewal amount, when the plan still has a bill to pay. */
  amountCents: number | null;
};

export type PlatformNonpayment = {
  graceDays: number;
  /** 0: the automatic suspension is turned off. */
  suspendDays: number;
  accounts: PlatformNonpaymentAccount[];
  totalAmountCents: number;
  truncated: boolean;
};

export type PlatformNonpaymentHoldResult = {
  tenantId: string;
  holdUntil: string;
  reactivated: boolean;
};

export type PlatformNonpaymentResendResult = { tenantId: string; sent: true };

/** Admin → Cobrança health: payment notices arriving, stuck Pix charges and grants ending soon. */
export type PlatformBillingHealth = {
  stripe: { lastEventAt: string | null; events24h: number };
  woovi: {
    lastPaidAt: string | null;
    paid24h: number;
    stuckCharges: {
      tenantId: string;
      userId: string;
      email: string | null;
      amountCents: number;
      expiresAt: string;
    }[];
  };
  pastDueSubscriptions: number;
  endingGrants: {
    tenantId: string;
    userId: string;
    email: string | null;
    plan: string | null;
    until: string;
    ended: boolean;
  }[];
};

/** A static Pix to the admin's own key (Admin → Cobrança → Pix na sua conta). */
export type PlatformPixKeyPayment = {
  id: string;
  tenantId: string;
  userId: string;
  email: string | null;
  kind: 'plan' | 'avulso';
  planSlug: string | null;
  cycle: 'monthly' | 'annual' | null;
  units: number | null;
  amountCents: number;
  /** Identifier printed in the QR. */
  txid: string;
  status: 'pending' | 'expired' | 'paid' | 'cancelled';
  createdAt: string;
  expiresAt: string | null;
  paidAt: string | null;
};

/** One UF whose NF-e goes through the SVC right now. */
export type PlatformSvcState = {
  uf: string;
  tpAmb: 1 | 2;
  authority: 'SVCAN' | 'SVCRS';
  enteredAt: string | null;
  dhCont: string | null;
};

export type PlatformAuditEvent = {
  id: string;
  actorEmail: string;
  action:
    | 'credit_grant'
    | 'plan_grant'
    | 'plan_grant_revoked'
    | 'plan_grant_extended'
    | 'payment_settings_changed'
    | 'deployment_mode_changed'
    | 'plan_created'
    | 'plan_updated'
    | 'coupon_created'
    | 'coupon_updated'
    | 'card_billing_setup'
    | 'pix_billing_setup'
    | 'pix_key_payment_confirmed'
    | 'pix_key_payment_rejected'
    | 'user_viewed'
    | 'account_suspended'
    | 'account_reactivated'
    | 'account_note'
    | 'communication_changed'
    | 'broadcast_sent'
    | 'account_deleted'
    | 'impersonation_started'
    | 'impersonation_ended'
    | 'nonpayment_hold'
    | 'nonpayment_resend'
    | 'two_factor_reset'
    // Old events: the release no longer exists, but the audit log keeps what was done.
    | 'nfe_access_changed'
    | 'nfce_access_set'
    | 'svc_forced_exit'
    | 'receipt_resend'
    | 'payment_refunded'
    | 'nfe_live_released'
    | 'nfe_live_revoked';
  targetTenantId: string | null;
  targetUserId: string | null;
  reason: string | null;
  payload: Record<string, unknown>;
  success: boolean;
  createdAt: string;
};

export type CreditGrantResult = {
  tenantId: string;
  amount: number;
  balance: number;
  replayed: boolean;
};

export type PlanGrantResult = {
  tenantId: string;
  plan: string;
  until: string | null;
  complimentary: boolean;
};

/** Admin → Cobrança. Secrets never appear: only where each comes from (panel, .env, none). */
export type PlatformPaymentSettings = PaymentSettingsView & {
  /** The mode this process is running in. */
  deploymentMode: 'cloud' | 'self_hosted';
  /** Saved in the admin (wins over the .env); null: the .env decides. */
  deploymentModeSaved: 'cloud' | 'self_hosted' | null;
  /** DEPLOYMENT_MODE of the .env. */
  deploymentModeEnv: 'cloud' | 'self_hosted';
  /** The saved mode differs from the running one: the processes are restarting. */
  deploymentModeRestarting: boolean;
  /**
   * The saved mode this server could not start in (startup kept the .env mode): the .env keys
   * it lacks, names only. Null when the saved mode runs or nothing was refused.
   */
  deploymentModeBlocked: {
    mode: 'cloud' | 'self_hosted';
    missing: string[];
  } | null;
  webhookUrls: {
    stripe: string | null;
    woovi: string | null;
    efi: string | null;
  };
};

/** Admin → Planos: one plan of the catalog with its subscribers. */
export type PlatformPlan = {
  slug: string;
  name: string;
  description: string;
  /** Null: a legacy plan without a price (off sale until one is set). */
  monthlyPriceCents: number | null;
  annualMonthlyCents: number | null;
  /** How much cheaper a month is in the annual cycle, rounded (0 to 100). */
  annualDiscountPercent: number;
  allowance: number;
  maxActiveCompanies: number;
  dailyLimit: number | null;
  supportTier: 'community' | 'email' | 'priority';
  sellable: boolean;
  visibility: 'public' | 'unlisted';
  featured: boolean;
  sortOrder: number;
  priceVersion: number;
  subscribers: { total: number; paying: number; complimentary: number };
};

/** What happened to the card price after a change (Stripe). */
export type PlatformPlanStripeStatus =
  'updated' | 'not_configured' | 'not_for_sale' | 'failed' | 'unchanged';

export type PlatformPlanSaveResult = {
  plan: PlatformPlan;
  stripe: PlatformPlanStripeStatus;
};

/** Admin → Cupons: a discount on the first payment of a plan. */
export type PlatformCoupon = {
  id: string;
  code: string;
  description: string | null;
  percentOff: number | null;
  amountOffCents: number | null;
  /** Empty: every plan. */
  planSlugs: string[];
  cycles: 'any' | 'monthly' | 'annual';
  maxRedemptions: number | null;
  expiresAt: string | null;
  active: boolean;
  redemptions: number;
  createdAt: string;
};

/** Admin → Vendas: by day (periods up to 92 days) or by month. */
export type PlatformSalesGroup = 'day' | 'month';

/** The days of a sales report, in America/Sao_Paulo (YYYY-MM-DD, `to` included). */
export interface PlatformSalesRange {
  from: string;
  to: string;
  group: PlatformSalesGroup;
}

export interface PlatformSalesReport {
  from: string;
  to: string;
  group: PlatformSalesGroup;
  totals: {
    count: number;
    amountCents: number;
    discountCents: number;
    /** Sales later refunded or disputed (still counted in the totals above). */
    reversedCount: number;
    reversedCents: number;
    /** Accounts that paid something in the period. */
    accounts: number;
  };
  series: Array<{ period: string; count: number; amountCents: number }>;
  byPlan: Array<{
    kind: 'plan' | 'avulso';
    planSlug: string | null;
    planName: string | null;
    cycle: string | null;
    count: number;
    /** Notes bought (avulso). */
    units: number;
    amountCents: number;
  }>;
  byProvider: Array<{ provider: string; count: number; amountCents: number }>;
  byCoupon: Array<{
    code: string;
    count: number;
    amountCents: number;
    discountCents: number;
  }>;
}

export interface PlatformSalesPayment {
  id: string;
  tenantId: string;
  email: string | null;
  kind: string;
  planSlug: string | null;
  cycle: string | null;
  units: number | null;
  provider: string;
  status: string;
  amountCents: number;
  discountCents: number;
  coupon: string | null;
  paidAt: string;
}
