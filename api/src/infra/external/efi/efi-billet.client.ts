import {
  BadGatewayException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import {
  httpsEfiTransport,
  type EfiCredentials,
  type EfiRequest,
  type EfiResponse,
  type EfiTransport,
} from './efi-pix.client';

/** Efí "API Cobranças" hosts (boletos), the same the official SDK uses. */
export const EFI_BILLET_URLS = {
  production: 'https://cobrancas.api.efipay.com.br',
  sandbox: 'https://cobrancas-h.api.efipay.com.br',
} as const;

/** Efí does not issue a boleto under R$ 5,00. */
export const EFI_BILLET_MIN_CENTS = 500;

export interface EfiBilletInput {
  /** Ours, up to 255 characters: comes back in notifications and reads. */
  customId: string;
  /** Item name shown on the boleto (up to 255). */
  description: string;
  amountCents: number;
  /** YYYY-MM-DD. */
  expireAt: string;
  /** CPF (11 digits) or CNPJ (14 digits): Efí requires one. */
  payer: { name: string; taxId: string; email?: string };
  /** Shown on the boleto (up to 80). */
  message?: string;
  /** Efí posts `notification=<token>` here when the charge changes; https only. */
  notificationUrl?: string;
}

export interface EfiBillet {
  chargeId: number;
  /** Linha digitável. */
  barcode: string;
  /** The Pix copia e cola of the "Bolix", when the account has a Pix key for it. */
  pixCode: string | null;
  pixQrCodeImage: string | null;
  link: string | null;
  pdfUrl: string | null;
}

export interface EfiBilletState {
  chargeId: number;
  /** waiting, paid, settled, unpaid, canceled, expired... kept open for new values. */
  status: string;
  totalCents: number;
  /** Paid at Efí (`paid`) or marked paid there by the account owner (`settled`). */
  paid: boolean;
  paidAt: Date | null;
}

const PAID_STATUSES = new Set(['paid', 'settled']);
const TOKEN_MARGIN_MS = 60_000;

/** Backend-only client of Efí's boletos. Same application credentials as the Pix API. */
export class EfiBilletClient {
  private readonly logger = new Logger(EfiBilletClient.name);
  private token: { value: string; expiresAt: number } | null = null;
  private readonly transport: EfiTransport;

  constructor(
    private readonly credentials: EfiCredentials,
    transport?: EfiTransport,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.transport = transport ?? httpsEfiTransport(credentials.certificate);
  }

  private get baseUrl(): string {
    return this.credentials.sandbox
      ? EFI_BILLET_URLS.sandbox
      : EFI_BILLET_URLS.production;
  }

  async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > this.now())
      return this.token.value;
    const basic = Buffer.from(
      `${this.credentials.clientId}:${this.credentials.clientSecret}`,
    ).toString('base64');
    const response = await this.send({
      method: 'POST',
      url: `${this.baseUrl}/v1/authorize`,
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ grant_type: 'client_credentials' }),
    });
    if (response.status === 401 || response.status === 403)
      throw new BadRequestException({
        code: 'BOLETO_NOT_ENABLED',
        message:
          'Efí refused the boleto API for this application. Enable "API Cobranças" for it in Efí.',
      });
    if (response.status < 200 || response.status >= 300)
      this.fail(response, 'POST', '/v1/authorize');
    const body = this.parse<{ access_token?: string; expires_in?: number }>(
      response,
    );
    if (!body.access_token)
      throw new BadGatewayException({
        code: 'PIX_PROVIDER_ERROR',
        message: 'Efí did not return an access token',
      });
    this.token = {
      value: body.access_token,
      expiresAt:
        this.now() +
        Math.max(0, (body.expires_in ?? 600) * 1000 - TOKEN_MARGIN_MS),
    };
    return this.token.value;
  }

  /** A boleto with Pix ("one-step"): ready to pay as soon as it returns. */
  async createBillet(input: EfiBilletInput): Promise<EfiBillet> {
    const taxId = input.payer.taxId.replace(/\D/g, '');
    if (taxId.length !== 11 && taxId.length !== 14)
      throw new BadRequestException({
        code: 'BOLETO_CUSTOMER_INVALID',
        message: 'A boleto needs the customer name and CPF or CNPJ',
      });
    const name = input.payer.name.slice(0, 255);
    const customer =
      taxId.length === 11
        ? { name, cpf: taxId }
        : { juridical_person: { corporate_name: name, cnpj: taxId } };
    const data = await this.call<{
      charge_id?: number;
      barcode?: string;
      pix?: { qrcode?: string; qrcode_image?: string };
      link?: string;
      billet_link?: string;
      pdf?: { charge?: string };
    }>('POST', '/v1/charge/one-step', {
      items: [
        {
          name: input.description.slice(0, 255),
          value: input.amountCents,
          amount: 1,
        },
      ],
      metadata: {
        custom_id: input.customId,
        ...(input.notificationUrl?.startsWith('https://')
          ? { notification_url: input.notificationUrl }
          : {}),
      },
      payment: {
        banking_billet: {
          expire_at: input.expireAt,
          customer: {
            ...customer,
            ...(input.payer.email ? { email: input.payer.email } : {}),
          },
          ...(input.message ? { message: input.message.slice(0, 80) } : {}),
        },
      },
    });
    if (typeof data.charge_id !== 'number' || !data.barcode)
      throw new BadGatewayException({
        code: 'PIX_PROVIDER_ERROR',
        message: 'Efí did not return the boleto',
      });
    return {
      chargeId: data.charge_id,
      barcode: data.barcode,
      pixCode: data.pix?.qrcode ?? null,
      pixQrCodeImage: data.pix?.qrcode_image ?? null,
      link: data.billet_link ?? data.link ?? null,
      pdfUrl: data.pdf?.charge ?? null,
    };
  }

  async getBillet(chargeId: number): Promise<EfiBilletState> {
    const data = await this.call<{
      charge_id?: number;
      status?: string;
      total?: number;
      paid_at?: string;
      payment?: { paid_at?: string };
    }>('GET', `/v1/charge/${chargeId}`);
    const status = data.status ?? 'waiting';
    const raw = data.paid_at ?? data.payment?.paid_at;
    const paidAt = raw ? new Date(raw) : null;
    return {
      chargeId: data.charge_id ?? chargeId,
      status,
      totalCents: typeof data.total === 'number' ? data.total : 0,
      paid: PAID_STATUSES.has(status),
      paidAt: paidAt && !Number.isNaN(paidAt.getTime()) ? paidAt : null,
    };
  }

  /** The boleto (and its Pix) can no longer be paid. */
  async cancelBillet(chargeId: number): Promise<void> {
    await this.call('PUT', `/v1/charge/${chargeId}/cancel`);
  }

  /** Efí wraps every answer in `{ code, data }`. */
  private async call<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const token = await this.accessToken();
    const response = await this.send({
      method,
      url: `${this.baseUrl}${path}`,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status < 200 || response.status >= 300)
      this.fail(response, method, path);
    if (!response.body) return {} as T;
    return (this.parse<{ data?: T }>(response).data ?? {}) as T;
  }

  private async send(request: EfiRequest): Promise<EfiResponse> {
    try {
      return await this.transport(request);
    } catch (error) {
      this.logger.warn({
        event: 'efi_billet_unreachable',
        method: request.method,
        url: request.url,
        reason: error instanceof Error ? error.message : 'unknown',
      });
      throw new BadGatewayException({
        code: 'PIX_PROVIDER_ERROR',
        message: 'Efí could not be reached',
      });
    }
  }

  private parse<T>(response: EfiResponse): T {
    try {
      return JSON.parse(response.body) as T;
    } catch {
      throw new BadGatewayException({
        code: 'PIX_PROVIDER_ERROR',
        message: 'Efí answered something that is not JSON',
      });
    }
  }

  /** Logs Efí's `error_description` (never a credential) and throws the right HTTP error. */
  private fail(response: EfiResponse, method: string, path: string): never {
    let reason = '';
    try {
      const body = JSON.parse(response.body) as {
        error?: string;
        error_description?: unknown;
      };
      const detail = body.error_description;
      const message =
        detail && typeof detail === 'object' && 'message' in detail
          ? (detail as { message?: unknown }).message
          : detail;
      const description = typeof message === 'string' ? message : '';
      reason = [body.error, description].filter(Boolean).join(': ');
    } catch {
      reason = '';
    }
    this.logger.warn({
      event: 'efi_billet_failed',
      method,
      path,
      status: response.status,
      reason: reason.slice(0, 300),
    });
    if (
      response.status >= 500 ||
      response.status === 401 ||
      response.status === 403
    )
      throw new BadGatewayException({
        code: 'PIX_PROVIDER_ERROR',
        message: `Efí request failed (${response.status})`,
      });
    throw new BadRequestException({
      code: 'PIX_PROVIDER_ERROR',
      message: `Efí: ${reason.slice(0, 300) || `request rejected (${response.status})`}`,
    });
  }
}
