import { Check, Column, Entity, PrimaryColumn } from 'typeorm';

/** Instance-wide payment settings (one row, id 1). Global like `nfe_contingency_states`: no RLS. */
@Entity('platform_payment_settings')
@Check(
  'ck_platform_payment_settings_deployment_mode',
  `"deployment_mode" IS NULL OR "deployment_mode" IN ('cloud', 'self_hosted')`,
)
@Check(
  'ck_platform_payment_settings_pix_provider',
  `pix_provider IS NULL OR pix_provider IN ('woovi', 'efi')`,
)
export class PlatformPaymentSettingsOrmEntity {
  @PrimaryColumn({ type: 'smallint' }) id!: number;
  @Column({ name: 'stripe_enabled', type: 'boolean', nullable: true })
  stripeEnabled!: boolean | null;
  @Column({ name: 'stripe_secret_key_enc', type: 'text', nullable: true })
  stripeSecretKeyEnc!: string | null;
  @Column({ name: 'stripe_webhook_secret_enc', type: 'text', nullable: true })
  stripeWebhookSecretEnc!: string | null;
  @Column({
    name: 'stripe_portal_configuration_id',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  stripePortalConfigurationId!: string | null;
  @Column({
    name: 'stripe_webhook_endpoint_id',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  stripeWebhookEndpointId!: string | null;
  @Column({ name: 'woovi_enabled', type: 'boolean', nullable: true })
  wooviEnabled!: boolean | null;
  @Column({ name: 'woovi_app_id_enc', type: 'text', nullable: true })
  wooviAppIdEnc!: string | null;
  @Column({ name: 'woovi_webhook_token_enc', type: 'text', nullable: true })
  wooviWebhookTokenEnc!: string | null;
  @Column({
    name: 'checkout_display_name',
    type: 'varchar',
    length: 60,
    nullable: true,
  })
  checkoutDisplayName!: string | null;
  @Column({ name: 'pix_key_enabled', type: 'boolean', nullable: true })
  pixKeyEnabled!: boolean | null;
  @Column({ name: 'pix_key', type: 'varchar', length: 77, nullable: true })
  pixKey!: string | null;
  @Column({ name: 'pix_key_name', type: 'varchar', length: 25, nullable: true })
  pixKeyName!: string | null;
  @Column({ name: 'pix_key_city', type: 'varchar', length: 15, nullable: true })
  pixKeyCity!: string | null;
  @Column({ name: 'efi_enabled', type: 'boolean', nullable: true })
  efiEnabled!: boolean | null;
  @Column({ name: 'efi_sandbox', type: 'boolean', nullable: true })
  efiSandbox!: boolean | null;
  @Column({ name: 'efi_client_id_enc', type: 'text', nullable: true })
  efiClientIdEnc!: string | null;
  @Column({ name: 'efi_client_secret_enc', type: 'text', nullable: true })
  efiClientSecretEnc!: string | null;
  @Column({ name: 'efi_certificate_enc', type: 'text', nullable: true })
  efiCertificateEnc!: string | null;
  @Column({ name: 'efi_pix_key', type: 'varchar', length: 77, nullable: true })
  efiPixKey!: string | null;
  @Column({ name: 'efi_webhook_token_enc', type: 'text', nullable: true })
  efiWebhookTokenEnc!: string | null;
  @Column({ name: 'pix_provider', type: 'varchar', length: 10, nullable: true })
  pixProvider!: 'woovi' | 'efi' | null;
  @Column({ name: 'renewal_notices_enabled', type: 'boolean', nullable: true })
  renewalNoticesEnabled!: boolean | null;
  @Column({
    name: 'renewal_notice_days',
    type: 'varchar',
    length: 40,
    nullable: true,
  })
  renewalNoticeDays!: string | null;
  @Column({ name: 'payment_grace_days', type: 'smallint', nullable: true })
  paymentGraceDays!: number | null;
  @Column({ name: 'nonpayment_suspend_days', type: 'smallint', nullable: true })
  nonpaymentSuspendDays!: number | null;
  @Column({ name: 'welcome_free_notes', type: 'smallint', nullable: true })
  welcomeFreeNotes!: number | null;
  @Column({
    name: 'deployment_mode',
    type: 'varchar',
    length: 12,
    nullable: true,
  })
  deploymentMode!: 'cloud' | 'self_hosted' | null;
  @Column({ name: 'updated_at', type: 'timestamptz', nullable: true })
  updatedAt!: Date | null;
  @Column({
    name: 'updated_by_email',
    type: 'varchar',
    length: 320,
    nullable: true,
  })
  updatedByEmail!: string | null;
}
