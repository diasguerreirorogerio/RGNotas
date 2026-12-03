import { HttpException, Injectable, Logger } from '@nestjs/common';
import { IS_SELF_HOSTED } from '@/shared/deployment-mode';
import {
  PaymentSettingsService,
  type PaymentSettingsInput,
} from '@/modules/payment-settings/application/payment-settings.service';
import {
  StripeSetupService,
  type StripeCheckResult,
} from '@/modules/payment-settings/application/stripe-setup.service';
import {
  WooviSetupService,
  type WooviCheckResult,
} from '@/modules/payment-settings/application/woovi-setup.service';
import {
  PlatformAdminAuditRepository,
  type PlatformAuditAction,
} from '../infra/platform-admin-audit.repository';
import type { PlatformPaymentSettings } from '../platform-admin.contract';
import type { PlatformAdminActor } from '../platform-admin.guard';

function errorCode(error: unknown): string {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (typeof body === 'object' && body && 'code' in body)
      return String(body.code);
  }
  return 'INTERNAL_ERROR';
}

/** Field names only: the audit never keeps a key, a token or a secret. */
const changedFields = (input: PaymentSettingsInput) =>
  Object.entries(input)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key)
    .sort();

/** Admin → Cobrança: the Stripe and Woovi settings, without .env edits or commands. */
@Injectable()
export class PlatformPaymentSettingsService {
  private readonly logger = new Logger(PlatformPaymentSettingsService.name);

  constructor(
    private readonly settings: PaymentSettingsService,
    private readonly stripeSetup: StripeSetupService,
    private readonly wooviSetup: WooviSetupService,
    private readonly audit: PlatformAdminAuditRepository,
  ) {}

  async get(): Promise<PlatformPaymentSettings> {
    await this.settings.refresh();
    return {
      deploymentMode: IS_SELF_HOSTED ? 'self_hosted' : 'cloud',
      ...this.settings.view(),
      webhookUrls: {
        stripe: this.stripeSetup.webhookUrl(),
        woovi: this.stripeSetup.wooviWebhookUrl(),
      },
    };
  }

  async update(
    actor: PlatformAdminActor,
    input: PaymentSettingsInput,
  ): Promise<PlatformPaymentSettings> {
    const fields = changedFields(input);
    try {
      if (input.stripeSecretKey)
        await this.stripeSetup.validateKey(input.stripeSecretKey.trim());
      if (input.wooviAppId)
        await this.wooviSetup.validateAppId(input.wooviAppId.trim());
      await this.settings.save(input, actor.email);
    } catch (error) {
      await this.record(actor, 'payment_settings_changed', false, {
        fields,
        error: errorCode(error),
      });
      throw error;
    }
    await this.record(actor, 'payment_settings_changed', true, { fields });
    return this.get();
  }

  check(): Promise<StripeCheckResult> {
    return this.stripeSetup.check();
  }

  async provision(actor: PlatformAdminActor): Promise<StripeCheckResult> {
    try {
      const result = await this.stripeSetup.provision(actor.email);
      await this.record(actor, 'card_billing_setup', true, {
        live: result.account.live,
        plans: result.plans.filter((p) => p.ready).map((p) => p.slug),
      });
      return result;
    } catch (error) {
      await this.record(actor, 'card_billing_setup', false, {
        error: errorCode(error),
      });
      throw error;
    }
  }

  wooviCheck(): Promise<WooviCheckResult> {
    return this.wooviSetup.check();
  }

  async wooviProvision(actor: PlatformAdminActor): Promise<WooviCheckResult> {
    try {
      const result = await this.wooviSetup.provision(actor.email);
      await this.record(actor, 'pix_billing_setup', result.ready, {
        events: result.events.filter((e) => e.active).map((e) => e.event),
      });
      return result;
    } catch (error) {
      await this.record(actor, 'pix_billing_setup', false, {
        error: errorCode(error),
      });
      throw error;
    }
  }

  private async record(
    actor: PlatformAdminActor,
    action: PlatformAuditAction,
    success: boolean,
    payload: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.audit.insert({
        actorUserId: actor.authUserId,
        actorEmail: actor.email,
        action,
        payload,
        success,
        ipHash: actor.ipHash,
      });
    } catch (auditError) {
      this.logger.error({
        event: 'platform_admin_payment_settings_audit_lost',
        actor: actor.email,
        action,
        success,
        auditError:
          auditError instanceof Error ? auditError.message : String(auditError),
      });
    }
  }
}
