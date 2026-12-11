import { createHash } from 'node:crypto';
import {
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  EfiPixClient,
  type EfiTransport,
} from '@/infra/external/efi/efi-pix.client';
import {
  PaymentSettingsService,
  type EfiConfig,
} from '@/modules/payment-settings/application/payment-settings.service';

/** Tests replace how requests leave the process. */
export const EFI_TRANSPORT = Symbol('EFI_TRANSPORT');

/**
 * The Efí client for what Admin → Cobrança has saved now. Rebuilt only when the credentials change,
 * so the OAuth token and the mTLS connection are reused between charges.
 */
@Injectable()
export class EfiClientProvider {
  private cached: { key: string; client: EfiPixClient } | null = null;

  constructor(
    private readonly settings: PaymentSettingsService,
    @Optional()
    @Inject(EFI_TRANSPORT)
    private readonly transport?: EfiTransport,
  ) {}

  config(): EfiConfig {
    return this.settings.efiConfig();
  }

  /** Throws 503 PIX_UNAVAILABLE while Efí is off or incomplete. */
  client(): EfiPixClient {
    const config = this.config();
    if (!config.ready || !config.certificate)
      throw new ServiceUnavailableException({
        code: 'PIX_UNAVAILABLE',
        message: 'Pix payments are not enabled',
      });
    return this.clientFor(config);
  }

  /** Also for checking credentials the admin has not switched on yet. */
  clientFor(
    config: Pick<
      EfiConfig,
      'sandbox' | 'clientId' | 'clientSecret' | 'certificate'
    >,
  ): EfiPixClient {
    const certificate = config.certificate ?? Buffer.alloc(0);
    const key = createHash('sha256')
      .update(String(config.sandbox))
      .update('\0')
      .update(config.clientId)
      .update('\0')
      .update(config.clientSecret)
      .update('\0')
      .update(certificate)
      .digest('hex');
    if (this.cached?.key === key) return this.cached.client;
    const client = new EfiPixClient(
      {
        sandbox: config.sandbox,
        clientId: config.clientId,
        clientSecret: config.clientSecret,
        certificate,
      },
      this.transport,
    );
    this.cached = { key, client };
    return client;
  }
}
