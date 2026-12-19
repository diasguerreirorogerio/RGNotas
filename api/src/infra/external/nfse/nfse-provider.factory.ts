import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { FiscalProvider } from './nfse-fiscal-provider';
import {
  MunicipalRoutingProvider,
  parseIssnetMode,
} from './issnet/municipal-routing.provider';
import {
  FAKE_NFSE_PROVIDER,
  ISSNET_NFSE_PROVIDER,
  OPEN_NFSE_PROVIDER,
} from './nfse.constants';

/**
 * Live goes to the real Sefin provider. Test goes to the real provider as well (the Sefin Produção
 * Restrita, no legal validity), unless `NFSE_TEST_PROVIDER=fake` keeps the in-process simulator
 * (automated tests only).
 *
 * With `NFSE_ISSNET` on (or `test`), the real side is a router: companies of Goiânia and Anápolis
 * outside the Simples Nacional go to the city's own web service, everyone else to the Sefin.
 */
@Injectable()
export class NfseProviderFactory {
  private readonly real: FiscalProvider;

  constructor(
    @Inject(FAKE_NFSE_PROVIDER) private readonly fake: FiscalProvider,
    @Inject(OPEN_NFSE_PROVIDER) national: FiscalProvider,
    private readonly config: ConfigService,
    @Optional() @Inject(ISSNET_NFSE_PROVIDER) issnet?: FiscalProvider,
  ) {
    const mode = parseIssnetMode(config.get<string>('NFSE_ISSNET'));
    this.real =
      issnet && mode !== 'off'
        ? new MunicipalRoutingProvider(national, issnet, mode)
        : national;
  }

  /** True when this environment's invoices never reach the Sefin (no certificate is needed). */
  isSimulated(apiKeyEnvironment: 'live' | 'test' | undefined): boolean {
    return (
      apiKeyEnvironment !== 'live' &&
      this.config.get<string>('NFSE_TEST_PROVIDER') === 'fake'
    );
  }

  resolve(apiKeyEnvironment: 'live' | 'test' | undefined): FiscalProvider {
    return this.isSimulated(apiKeyEnvironment) ? this.fake : this.real;
  }
}
