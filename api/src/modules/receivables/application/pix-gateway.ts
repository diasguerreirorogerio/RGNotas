import type { EfiPixClient } from '@/infra/external/efi/efi-pix.client';
import type { WooviClient } from '@/infra/external/woovi/woovi.client';
import { NOTE_CHARGE_PREFIX } from '../domain/receivable';

export interface PixGatewayChargeInput {
  /** `nfcob-<uuid>`: our id of the charge, whatever the provider. */
  correlationId: string;
  amountCents: number;
  /** Shown to the payer (up to 140 characters). */
  comment: string;
  expiresInSeconds: number;
  /** Only with a valid CPF/CNPJ (11 or 14 digits). */
  customer?: { name: string; taxId: string; email?: string };
}

export interface PixGatewayCharge {
  brCode: string;
  qrCodeImage: string | null;
  paymentLink: string | null;
}

export interface PixGatewayState {
  /** The provider says the charge is paid. */
  paid: boolean;
  paidCents: number;
  paidAt: Date | null;
}

/** One charge API for the company's Pix account, Woovi or Efí. */
export interface PixGateway {
  createCharge(input: PixGatewayChargeInput): Promise<PixGatewayCharge>;
  getCharge(correlationId: string): Promise<PixGatewayState>;
  /** The payer can no longer pay it. */
  deleteCharge(correlationId: string): Promise<void>;
}

/** Efí's txid (26-35 letters and digits): the uuid of the correlation id, without dashes. */
export function efiTxidOf(correlationId: string): string {
  return correlationId.slice(NOTE_CHARGE_PREFIX.length).replace(/-/g, '');
}

/** The correlation id of an Efí txid made by `efiTxidOf`, or null for any other txid. */
export function correlationIdOfEfiTxid(txid: string): string | null {
  if (!/^[0-9a-f]{32}$/.test(txid)) return null;
  const parts = [
    txid.slice(0, 8),
    txid.slice(8, 12),
    txid.slice(12, 16),
    txid.slice(16, 20),
    txid.slice(20),
  ];
  return `${NOTE_CHARGE_PREFIX}${parts.join('-')}`;
}

export function wooviGateway(client: WooviClient): PixGateway {
  return {
    async createCharge(input) {
      const charge = await client.createCharge({
        correlationID: input.correlationId,
        valueCents: input.amountCents,
        comment: input.comment,
        expiresInSeconds: input.expiresInSeconds,
        ...(input.customer
          ? {
              customer: {
                name: input.customer.name,
                taxID: input.customer.taxId,
                ...(input.customer.email
                  ? { email: input.customer.email }
                  : {}),
              },
            }
          : {}),
      });
      return {
        brCode: charge.brCode,
        qrCodeImage: charge.qrCodeImage || null,
        paymentLink: charge.paymentLinkUrl || null,
      };
    },
    async getCharge(correlationId) {
      const remote = await client.getCharge(correlationId);
      return {
        paid: remote.status === 'COMPLETED',
        paidCents: remote.value,
        paidAt: null,
      };
    },
    async deleteCharge(correlationId) {
      await client.deleteCharge(correlationId);
    },
  };
}

export function efiGateway(client: EfiPixClient, pixKey: string): PixGateway {
  return {
    async createCharge(input) {
      const charge = await client.createCharge({
        txid: efiTxidOf(input.correlationId),
        amountCents: input.amountCents,
        expiresInSeconds: input.expiresInSeconds,
        pixKey,
        description: input.comment,
        ...(input.customer
          ? {
              payer: {
                name: input.customer.name,
                taxId: input.customer.taxId,
              },
            }
          : {}),
      });
      return {
        brCode: charge.brCode,
        qrCodeImage: charge.qrCodeImage,
        paymentLink: charge.paymentLinkUrl,
      };
    },
    async getCharge(correlationId) {
      const remote = await client.getCharge(efiTxidOf(correlationId));
      return {
        paid: remote.status === 'CONCLUIDA',
        paidCents: remote.paidCents,
        paidAt: remote.paidAt,
      };
    },
    async deleteCharge(correlationId) {
      await client.cancelCharge(efiTxidOf(correlationId));
    },
  };
}
