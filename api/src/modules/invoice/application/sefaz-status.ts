import { UF_TABLE } from '@/infra/external/nfe/sefaz/uf';
import type { Uf } from '@/modules/fiscal-core/domain/ports/authority.port';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';
import {
  nfceBreakerAuthority,
  nfeBreakerAuthority,
  type FiscalAuthorityStatus,
} from './fiscal-portal-breaker';

export interface SefazStatus {
  /** The breaker name, `nfce-go-2`. */
  authority: string;
  model: 55 | 65;
  /** The UFs of the account's companies served by this authority (`SVRS` serves many). */
  ufs: string[];
  /** The authority the SEFAZ table names: `GO`, `SVRS`, `SVAN`. */
  authorizer: string;
  available: boolean;
  since: Date | null;
}

/**
 * The SEFAZ authorities that matter to an account: those that authorize the NF-e and the NFC-e of
 * the UFs where its companies are, in its environment. One is down when its circuit breaker is
 * open (emissions are failing) or its last connection test failed. Only the down ones are listed.
 */
export function sefazOutages(
  companyUfs: Iterable<string | undefined | null>,
  environment: ExecutionEnvironment,
  breakers: FiscalAuthorityStatus[],
  probes: { authority: string; reachable: boolean; checkedAt: string }[],
): SefazStatus[] {
  const tpAmb = environment === 'live' ? 1 : 2;
  const wanted = new Map<
    string,
    { model: 55 | 65; authorizer: string; ufs: Set<string> }
  >();
  for (const raw of companyUfs) {
    const uf = raw?.trim().toUpperCase() as Uf | undefined;
    const info = uf ? UF_TABLE[uf] : undefined;
    if (!uf || !info) continue;
    for (const [model, authorizer, name] of [
      [55, info.authorizer55, nfeBreakerAuthority(info.authorizer55, tpAmb)],
      [65, info.authorizer65, nfceBreakerAuthority(info.authorizer65, tpAmb)],
    ] as const) {
      const found = wanted.get(name) ?? {
        model,
        authorizer,
        ufs: new Set<string>(),
      };
      found.ufs.add(uf);
      wanted.set(name, found);
    }
  }
  const out: SefazStatus[] = [];
  for (const [authority, info] of wanted) {
    const breaker = breakers.find((b) => b.authority === authority);
    const probe = probes.find((p) => p.authority === authority);
    const breakerDown = breaker ? !breaker.available : false;
    const probeDown = probe ? !probe.reachable : false;
    if (!breakerDown && !probeDown) continue;
    out.push({
      authority,
      model: info.model,
      ufs: [...info.ufs].sort(),
      authorizer: info.authorizer,
      available: false,
      // A failed connection test alone says it is down now, not since when.
      since: breakerDown ? (breaker?.since ?? null) : null,
    });
  }
  return out.sort((a, b) => a.authority.localeCompare(b.authority));
}
