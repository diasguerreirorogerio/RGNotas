import { randomUUID } from 'node:crypto';
import https from 'node:https';
import { createSecureContext } from 'node:tls';
import {
  BadGatewayException,
  BadRequestException,
  Logger,
} from '@nestjs/common';

/** Efí Pix API hosts (the same the official SDK uses). */
export const EFI_PIX_URLS = {
  production: 'https://pix.api.efipay.com.br',
  sandbox: 'https://pix-h.api.efipay.com.br',
} as const;

export interface EfiCredentials {
  /** Homologação (pix-h) instead of the real API. */
  sandbox: boolean;
  clientId: string;
  clientSecret: string;
  /** The .p12 Efí issues for the application (no password). Every call uses it for mTLS. */
  certificate: Buffer;
}

export interface EfiRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}
export interface EfiResponse {
  status: number;
  body: string;
}
/** How a request leaves the process; tests swap it for a fake. */
export type EfiTransport = (request: EfiRequest) => Promise<EfiResponse>;

export interface EfiChargeInput {
  /** 26 to 35 letters and digits; see `newEfiTxid`. */
  txid: string;
  amountCents: number;
  expiresInSeconds: number;
  /** The receiver's Pix key, registered in the same Efí account. */
  pixKey: string;
  /** Shown to the payer in the bank app (up to 140 characters). */
  description?: string;
  payer?: { name: string; taxId: string };
}
export interface EfiCharge {
  txid: string;
  brCode: string;
  /** PNG as a data URI. */
  qrCodeImage: string | null;
  /** Efí's page with the QR, for the payer. */
  paymentLinkUrl: string | null;
}
export type EfiChargeStatus =
  | 'ATIVA'
  | 'CONCLUIDA'
  | 'REMOVIDA_PELO_USUARIO_RECEBEDOR'
  | 'REMOVIDA_PELO_PSP';
export interface EfiChargeState {
  txid: string;
  /** One of `EfiChargeStatus`, kept open for values Efí may add. */
  status: string;
  /** `valor.original` in cents. */
  amountCents: number;
  /** Sum of the Pix received for this charge, in cents (0 while unpaid). */
  paidCents: number;
  /** When the last Pix arrived. */
  paidAt: Date | null;
}

/** What Efí said about a refund (`devolucao`): it can still be on its way. */
export interface EfiRefund {
  status: 'processing' | 'done' | 'rejected';
  /** Efí's `rtrId`, the refund's id at the Central Bank. */
  reference: string | null;
}

const TOKEN_MARGIN_MS = 60_000;

/** A txid Efí accepts: 32 hex characters (within 26-35, letters and digits only). */
export function newEfiTxid(): string {
  return randomUUID().replace(/-/g, '');
}

/** "10.5" or "10.50" → 1050. */
export function efiCents(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

const money = (cents: number) => (cents / 100).toFixed(2);

/**
 * Throws a 400 when the file is not a .p12 Node can open without a password: Efí's certificate has
 * none, and a wrong file would only fail later, on the first charge.
 */
export function assertEfiCertificate(certificate: Buffer): void {
  try {
    createSecureContext({ pfx: certificate, passphrase: '' });
  } catch {
    throw new BadRequestException({
      code: 'EFI_CERTIFICATE_INVALID',
      message:
        'The file is not a valid Efí .p12 certificate (it must have no password)',
    });
  }
}

/** The real transport: HTTPS with the account's certificate (mTLS) and a 15 s timeout. */
export function httpsEfiTransport(certificate: Buffer): EfiTransport {
  const agent = new https.Agent({
    pfx: certificate,
    passphrase: '',
    keepAlive: true,
  });
  return (request) =>
    new Promise((resolve, reject) => {
      const req = https.request(
        request.url,
        {
          method: request.method,
          headers: request.headers,
          agent,
          timeout: 15_000,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () =>
            resolve({
              status: res.statusCode ?? 0,
              body: Buffer.concat(chunks).toString('utf8'),
            }),
          );
          res.on('error', reject);
        },
      );
      req.on('timeout', () => req.destroy(new Error('Efí request timed out')));
      req.on('error', reject);
      if (request.body !== undefined) req.write(request.body);
      req.end();
    });
}

/** Backend-only client of the Efí Pix API. Credentials and certificate never leave the server. */
export class EfiPixClient {
  private readonly logger = new Logger(EfiPixClient.name);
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
      ? EFI_PIX_URLS.sandbox
      : EFI_PIX_URLS.production;
  }

  /** OAuth client credentials; the token is reused until a minute before it expires. */
  async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > this.now())
      return this.token.value;
    const basic = Buffer.from(
      `${this.credentials.clientId}:${this.credentials.clientSecret}`,
    ).toString('base64');
    const response = await this.send({
      method: 'POST',
      url: `${this.baseUrl}/oauth/token`,
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ grant_type: 'client_credentials' }),
    });
    if (response.status === 401 || response.status === 403)
      throw new BadRequestException({
        code: 'EFI_CREDENTIALS_INVALID',
        message:
          'Efí rejected the Client ID, the Client Secret or the certificate. Check them and the environment.',
      });
    if (response.status < 200 || response.status >= 300)
      this.fail(response, 'POST', '/oauth/token');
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
        Math.max(0, (body.expires_in ?? 3600) * 1000 - TOKEN_MARGIN_MS),
    };
    return this.token.value;
  }

  /** An immediate charge (`cob`) with its copy-and-paste code and QR image. */
  async createCharge(input: EfiChargeInput): Promise<EfiCharge> {
    const taxId = input.payer?.taxId.replace(/\D/g, '') ?? '';
    const charge = await this.call<{
      txid?: string;
      pixCopiaECola?: string;
      loc?: { id?: number };
    }>('PUT', `/v2/cob/${encodeURIComponent(input.txid)}`, {
      calendario: { expiracao: input.expiresInSeconds },
      ...(input.payer && (taxId.length === 11 || taxId.length === 14)
        ? {
            devedor: {
              [taxId.length === 11 ? 'cpf' : 'cnpj']: taxId,
              nome: input.payer.name.slice(0, 200),
            },
          }
        : {}),
      valor: { original: money(input.amountCents) },
      chave: input.pixKey,
      ...(input.description
        ? { solicitacaoPagador: input.description.slice(0, 140) }
        : {}),
    });
    if (!charge.pixCopiaECola)
      throw new BadGatewayException({
        code: 'PIX_PROVIDER_ERROR',
        message: 'Efí did not return the Pix code',
      });
    let qr: { imagemQrcode?: string; linkVisualizacao?: string } = {};
    if (charge.loc?.id !== undefined) {
      // Only the picture and Efí's page: the copy-and-paste code above is enough to pay.
      qr = await this.call<typeof qr>(
        'GET',
        `/v2/loc/${charge.loc.id}/qrcode`,
      ).catch(() => ({}));
    }
    return {
      txid: charge.txid ?? input.txid,
      brCode: charge.pixCopiaECola,
      qrCodeImage: qr.imagemQrcode ?? null,
      paymentLinkUrl: qr.linkVisualizacao ?? null,
    };
  }

  async getCharge(txid: string): Promise<EfiChargeState> {
    const charge = await this.call<{
      txid?: string;
      status?: string;
      valor?: { original?: string };
      pix?: Array<{ valor?: string; horario?: string }>;
    }>('GET', `/v2/cob/${encodeURIComponent(txid)}`);
    const pix = charge.pix ?? [];
    const last = pix
      .map((p) => (p.horario ? new Date(p.horario) : null))
      .filter((d): d is Date => !!d && !Number.isNaN(d.getTime()))
      .sort((a, b) => b.getTime() - a.getTime())[0];
    return {
      txid: charge.txid ?? txid,
      status: charge.status ?? 'ATIVA',
      amountCents: efiCents(charge.valor?.original),
      paidCents: pix.reduce((sum, p) => sum + efiCents(p.valor), 0),
      paidAt: last ?? null,
    };
  }

  /**
   * Returns `amountCents` of a paid charge to the payer (`devolucao`). `refundId` is ours (letters and
   * digits, up to 35): asking again with the same id gets the same refund, never a second one.
   */
  async refund(
    txid: string,
    refundId: string,
    amountCents: number,
  ): Promise<EfiRefund> {
    const charge = await this.call<{
      pix?: Array<{ endToEndId?: string; valor?: string }>;
    }>('GET', `/v2/cob/${encodeURIComponent(txid)}`);
    const pix = (charge.pix ?? []).find(
      (p) => p.endToEndId && efiCents(p.valor) >= amountCents,
    );
    if (!pix?.endToEndId)
      throw new BadRequestException({
        code: 'PIX_REFUND_UNAVAILABLE',
        message: 'Efí has no Pix received for this charge to return.',
      });
    const refund = await this.call<{ status?: string; rtrId?: string }>(
      'PUT',
      `/v2/pix/${encodeURIComponent(pix.endToEndId)}/devolucao/${encodeURIComponent(refundId)}`,
      { valor: money(amountCents) },
    );
    return {
      status:
        refund.status === 'DEVOLVIDO'
          ? 'done'
          : refund.status === 'NAO_REALIZADO'
            ? 'rejected'
            : 'processing',
      reference: refund.rtrId ?? null,
    };
  }

  /** The payer can no longer pay it. */
  async cancelCharge(txid: string): Promise<void> {
    await this.call('PATCH', `/v2/cob/${encodeURIComponent(txid)}`, {
      status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR',
    });
  }

  /**
   * Points the key's notifications to `url`. Efí skips mTLS towards us (`x-skip-mtls-checking`),
   * so the URL carries a secret token instead. Efí sends a test notification that must answer 2xx.
   */
  async setWebhook(pixKey: string, url: string): Promise<void> {
    await this.call(
      'PUT',
      `/v2/webhook/${encodeURIComponent(pixKey)}`,
      { webhookUrl: url },
      { 'x-skip-mtls-checking': 'true' },
    );
  }

  /** Stops the key's notifications; nothing to do when there is no webhook. */
  async deleteWebhook(pixKey: string): Promise<void> {
    try {
      await this.call('DELETE', `/v2/webhook/${encodeURIComponent(pixKey)}`);
    } catch (error) {
      if (!(error instanceof EfiNotFound)) throw error;
    }
  }

  /** The URL registered for the key, or null when there is none. */
  async getWebhook(pixKey: string): Promise<string | null> {
    try {
      const body = await this.call<{ webhookUrl?: string }>(
        'GET',
        `/v2/webhook/${encodeURIComponent(pixKey)}`,
      );
      return body.webhookUrl ?? null;
    } catch (error) {
      if (error instanceof EfiNotFound) return null;
      throw error;
    }
  }

  private async call<T>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<T> {
    const token = await this.accessToken();
    const response = await this.send({
      method,
      url: `${this.baseUrl}${path}`,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...extraHeaders,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 404 && (method === 'GET' || method === 'DELETE'))
      throw new EfiNotFound();
    if (response.status < 200 || response.status >= 300)
      this.fail(response, method, path);
    return response.body ? this.parse<T>(response) : ({} as T);
  }

  private async send(request: EfiRequest): Promise<EfiResponse> {
    try {
      return await this.transport(request);
    } catch (error) {
      this.logger.warn({
        event: 'efi_request_unreachable',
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

  /** Logs Efí's `nome`/`mensagem` (never a credential) and throws the right HTTP error. */
  private fail(response: EfiResponse, method: string, path: string): never {
    let reason = '';
    try {
      const body = JSON.parse(response.body) as {
        nome?: string;
        mensagem?: string;
      };
      reason = [body.nome, body.mensagem].filter(Boolean).join(': ');
    } catch {
      reason = '';
    }
    this.logger.warn({
      event: 'efi_request_failed',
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

class EfiNotFound extends Error {}
