import {
  BadRequestException,
  HttpException,
  UnprocessableEntityException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { IS_SELF_HOSTED, type DeploymentMode } from '@/shared/deployment-mode';
import {
  ENV_DEPLOYMENT_MODE_KEY,
  blockedDeploymentMode,
} from '@/shared/deployment-mode-env';
import { configIssuesForMode } from '@/infra/config/env.schema';
import { DeploymentModeWatcher } from '@/modules/payment-settings/application/deployment-mode-watcher.service';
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
  EfiSetupService,
  type EfiCheckResult,
} from '@/modules/payment-settings/application/efi-setup.service';
import {
  PlatformAdminAuditRepository,
  type PlatformAuditAction,
} from '../infra/platform-admin-audit.repository';
import {
  PixKeyPaymentsService,
  type StatementReview,
} from '@/modules/billing/application/pix-key-payments.service';
import { normalizePixKey, pixText } from '@/modules/billing/domain/pix-br-code';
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
    private readonly pixKey: PixKeyPaymentsService,
    private readonly modeWatcher: DeploymentModeWatcher,
    private readonly efiSetup: EfiSetupService,
  ) {}

  /** The .env keys that would stop the app in a mode; tests replace it. */
  issuesForMode = configIssuesForMode;

  async get(): Promise<PlatformPaymentSettings> {
    await this.settings.refresh();
    const running: DeploymentMode = IS_SELF_HOSTED ? 'self_hosted' : 'cloud';
    const saved = this.settings.storedDeploymentMode();
    const blocked = blockedDeploymentMode();
    return {
      deploymentMode: running,
      deploymentModeSaved: saved,
      deploymentModeEnv:
        (process.env[ENV_DEPLOYMENT_MODE_KEY] ??
          process.env.DEPLOYMENT_MODE) === 'self_hosted'
          ? 'self_hosted'
          : 'cloud',
      deploymentModeRestarting:
        saved !== null && saved !== running && blocked?.mode !== saved,
      deploymentModeBlocked: blocked?.mode === saved ? blocked : null,
      ...this.settings.view(),
      webhookUrls: {
        stripe: this.stripeSetup.webhookUrl(),
        woovi: this.stripeSetup.wooviWebhookUrl(),
        efi:
          this.stripeSetup.webhookUrl()?.replace(/stripe$/, 'efi-pix') ?? null,
      },
    };
  }

  async update(
    actor: PlatformAdminActor,
    raw: PaymentSettingsInput,
  ): Promise<PlatformPaymentSettings> {
    const fields = changedFields(raw);
    try {
      const input = this.cleanPixKey(raw);
      if (input.stripeSecretKey)
        await this.stripeSetup.validateKey(input.stripeSecretKey.trim());
      if (input.wooviAppId)
        await this.wooviSetup.validateAppId(input.wooviAppId.trim());
      await this.efiSetup.validate(input);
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

  efiCheck(): Promise<EfiCheckResult> {
    return this.efiSetup.check();
  }

  async efiProvision(actor: PlatformAdminActor): Promise<EfiCheckResult> {
    try {
      const result = await this.efiSetup.provision(actor.email);
      await this.record(actor, 'pix_billing_setup', result.ready, {
        provider: 'efi',
      });
      return result;
    } catch (error) {
      await this.record(actor, 'pix_billing_setup', false, {
        provider: 'efi',
        error: errorCode(error),
      });
      throw error;
    }
  }

  /** The key as the Pix directory stores it; name and city as the QR can carry them. */
  private cleanPixKey(input: PaymentSettingsInput): PaymentSettingsInput {
    const out = { ...input };
    if (input.pixKey) {
      const key = normalizePixKey(input.pixKey);
      if (!key)
        throw new BadRequestException({
          code: 'PIX_KEY_INVALID',
          message: 'Use a CPF, CNPJ, e-mail, phone (+55...) or random Pix key',
        });
      out.pixKey = key.key;
    }
    if (input.efiPixKey) {
      const key = normalizePixKey(input.efiPixKey);
      if (!key)
        throw new BadRequestException({
          code: 'PIX_KEY_INVALID',
          message: 'Use a CPF, CNPJ, e-mail, phone (+55...) or random Pix key',
        });
      out.efiPixKey = key.key;
    }
    if (input.pixKeyName) out.pixKeyName = pixText(input.pixKeyName, 25);
    if (input.pixKeyCity) out.pixKeyCity = pixText(input.pixKeyCity, 15);
    return out;
  }

  reviewStatement(content: string): Promise<StatementReview> {
    return this.pixKey.reviewStatement(content);
  }

  async confirmPixKey(
    actor: PlatformAdminActor,
    id: string,
    statementRef: string | null,
  ): Promise<{ id: string; status: 'paid' }> {
    try {
      const intent = await this.pixKey.confirm(id, statementRef);
      await this.record(
        actor,
        'pix_key_payment_confirmed',
        true,
        {
          payment_id: id,
          kind: intent.kind,
          plan_slug: intent.planSlug,
          units: intent.units,
          amount_cents: intent.amountCents,
          by_statement: !!statementRef,
        },
        intent.tenantId,
      );
      return { id, status: 'paid' };
    } catch (error) {
      await this.record(actor, 'pix_key_payment_confirmed', false, {
        payment_id: id,
        error: errorCode(error),
      });
      throw error;
    }
  }

  async rejectPixKey(
    actor: PlatformAdminActor,
    id: string,
  ): Promise<{ id: string; status: 'cancelled' }> {
    try {
      const intent = await this.pixKey.reject(id);
      await this.record(
        actor,
        'pix_key_payment_rejected',
        true,
        { payment_id: id, amount_cents: intent.amountCents },
        intent.tenantId,
      );
      return { id, status: 'cancelled' };
    } catch (error) {
      await this.record(actor, 'pix_key_payment_rejected', false, {
        payment_id: id,
        error: errorCode(error),
      });
      throw error;
    }
  }

  /**
   * Saves the instance mode (cloud sells plans; self_hosted is unlimited, no billing). The API and
   * the worker restart by themselves within 30 seconds to apply it.
   */
  async setDeploymentMode(
    actor: PlatformAdminActor,
    mode: DeploymentMode,
  ): Promise<PlatformPaymentSettings> {
    const from = this.settings.storedDeploymentMode();
    const running: DeploymentMode = IS_SELF_HOSTED ? 'self_hosted' : 'cloud';
    try {
      // The API restarts into the new mode: refuse a mode the .env cannot start, or it loops.
      const missing = this.issuesForMode(process.env, mode);
      if (missing.length > 0)
        throw new UnprocessableEntityException({
          code: 'DEPLOYMENT_MODE_CONFIG_INVALID',
          message: `The server cannot start in ${mode} with this .env: ${missing.join(', ')}`,
          details: missing.map((field) => ({
            field,
            code: 'DEPLOYMENT_MODE_CONFIG_INVALID',
            message: `${field} is missing or invalid for ${mode}`,
          })),
        });
      await this.settings.saveDeploymentMode(mode, actor.email);
    } catch (error) {
      await this.record(actor, 'deployment_mode_changed', false, {
        from: from ?? running,
        to: mode,
        error: errorCode(error),
      });
      throw error;
    }
    await this.record(actor, 'deployment_mode_changed', true, {
      from: from ?? running,
      to: mode,
    });
    if (mode !== running) this.modeWatcher.checkSoon();
    return this.get();
  }

  private async record(
    actor: PlatformAdminActor,
    action: PlatformAuditAction,
    success: boolean,
    payload: Record<string, unknown>,
    targetTenantId: string | null = null,
  ): Promise<void> {
    try {
      await this.audit.insert({
        actorUserId: actor.authUserId,
        actorEmail: actor.email,
        action,
        targetTenantId,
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
