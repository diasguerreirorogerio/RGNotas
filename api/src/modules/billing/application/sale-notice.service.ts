import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { EmailService } from '@/modules/email/application/email.service';
import { TenantRecipientsService } from '@/modules/credits-alerts/tenant-recipients.service';
import { parsePlatformAdminEmails } from '@/modules/auth/application/platform-admin.policy';
import { saleNoticeEmail } from '@/infra/external/email/email-templates';
import { BillingRepository } from '../domain/billing.repository';
import {
  PaymentIntentStore,
  type PaymentIntent,
} from '../domain/payment-intent';
import { formatBrl } from '../domain/renewal-invoice';
import {
  SALE_CONFIRMED,
  type SaleConfirmedEvent,
} from '../domain/sale-confirmed.event';

/** The confirmation may still be committing: look again a little later before giving up. */
const SALE_WAITS_MS = [0, 2_000, 10_000];
const DEFAULT_APP_URL = 'http://localhost:3000';

const METHOD: Record<PaymentIntent['provider'], string> = {
  efi: 'Pix (Efí)',
  woovi: 'Pix (Woovi)',
  pix_key: 'Pix (chave)',
  stripe: 'Cartão',
};

/**
 * Tells the platform admins (PLATFORM_ADMIN_EMAILS) about every payment received. The event is
 * published once per confirmed payment, so a redelivered webhook never e-mails twice.
 */
@Injectable()
export class SaleNoticeService {
  private readonly logger = new Logger(SaleNoticeService.name);
  private readonly admins: string[];

  constructor(
    private readonly intents: PaymentIntentStore,
    private readonly billing: BillingRepository,
    private readonly recipients: TenantRecipientsService,
    private readonly email: EmailService,
    private readonly config: ConfigService,
  ) {
    this.admins = [
      ...parsePlatformAdminEmails(config.get<string>('PLATFORM_ADMIN_EMAILS')),
    ];
  }

  @OnEvent(SALE_CONFIRMED)
  async onSaleConfirmed(
    event: SaleConfirmedEvent,
    waits: readonly number[] = SALE_WAITS_MS,
  ): Promise<void> {
    if (this.admins.length === 0) return;
    try {
      for (const wait of waits) {
        if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
        const sent = await runWithTenant(event.tenantId, () =>
          this.send(event.tenantId, event.paymentId),
        );
        if (sent !== 'not-paid') return;
      }
    } catch (error) {
      this.logger.warn({
        event: 'sale_notice_failed',
        tenantId: event.tenantId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async send(
    tenantId: string,
    paymentId: string,
  ): Promise<'sent' | 'skipped' | 'not-paid'> {
    const intent = await this.intents.findById(tenantId, paymentId);
    if (!intent) return 'skipped';
    if (intent.status !== 'paid') return 'not-paid';
    const owner = (await this.recipients.ownerUsersFor(tenantId))[0];
    const message = saleNoticeEmail({
      item: await this.item(intent),
      amount: formatBrl(intent.amountCents),
      method: METHOD[intent.provider] ?? intent.provider,
      paidAt: formatBrtDateTime(intent.paidAt ?? new Date()),
      customerName: owner?.name?.trim() || null,
      customerEmail: owner?.email ?? null,
      discount: intent.discountCents ? formatBrl(intent.discountCents) : null,
      adminUrl: `${this.appBase()}/app/admin`,
    });
    for (const address of this.admins)
      await this.email.enqueueNotice(address, message);
    return 'sent';
  }

  private async item(intent: PaymentIntent): Promise<string> {
    if (intent.kind === 'avulso') {
      const units = intent.units ?? 0;
      return units === 1 ? '1 nota avulsa' : `${units} notas avulsas`;
    }
    const plan = intent.planSlug
      ? await this.billing.plan(intent.planSlug)
      : null;
    const name = plan?.name ?? intent.planSlug ?? 'plano';
    return `Plano ${name} (${intent.cycle === 'annual' ? 'anual' : 'mensal'})`;
  }

  private appBase(): string {
    return (this.config.get<string>('APP_URL') ?? DEFAULT_APP_URL)
      .replace(/\/+$/, '')
      .replace(/\/app$/, '');
  }
}

function formatBrtDateTime(at: Date): string {
  const zone = { timeZone: 'America/Sao_Paulo' } as const;
  const day = new Intl.DateTimeFormat('pt-BR', {
    ...zone,
    dateStyle: 'short',
  }).format(at);
  const time = new Intl.DateTimeFormat('pt-BR', {
    ...zone,
    timeStyle: 'short',
  }).format(at);
  return `${day} às ${time}`;
}
