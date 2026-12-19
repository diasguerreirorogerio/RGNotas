/**
 * Cities whose NFS-e, for companies outside the Simples Nacional, goes to the city's own web
 * service (ISSNet, by Nota Control) in the national layout (DPS v1.01), not to the Sefin Nacional.
 *
 * MEI and Simples Nacional ME/EPP of these cities issue on the national system (Emissor Nacional /
 * Sefin API) since 01/11/2026 (Resolução CGSN nº 191/2026): they keep going to the Sefin.
 * Sources and dates in `docs/fiscal/nfse-goiania-anapolis.md`.
 */
export interface IssnetMunicipality {
  ibge: string;
  name: string;
  /** Path segment of the production web service (`/wsnfsenacional/<slug>/nfse.asmx`). */
  slug: string;
}

export const ISSNET_MUNICIPALITIES: Readonly<
  Record<string, IssnetMunicipality>
> = {
  '5208707': { ibge: '5208707', name: 'Goiânia', slug: 'goiania' },
  '5201108': { ibge: '5201108', name: 'Anápolis', slug: 'anapolis' },
};

const HOST = 'https://nfse.issnetonline.com.br/wsnfsenacional';

/** The one homologation web service of the national layout, shared by every ISSNet city. */
export const ISSNET_HOMOLOGATION_URL = `${HOST}/homologacao/nfse.asmx`;

export function issnetMunicipality(
  code: string | undefined,
): IssnetMunicipality | undefined {
  return code ? ISSNET_MUNICIPALITIES[code] : undefined;
}

/**
 * Production address of the city's web service. `overrides` (from `NFSE_ISSNET_URLS`, a JSON
 * object by IBGE code) wins: the Anápolis address follows the Goiânia pattern and was not
 * published by the city, so it can be corrected without a new version.
 */
export function issnetProductionUrl(
  municipality: IssnetMunicipality,
  overrides: Readonly<Record<string, string>> = {},
): string {
  return (
    overrides[municipality.ibge] ?? `${HOST}/${municipality.slug}/nfse.asmx`
  );
}

/** `NFSE_ISSNET_URLS`: `{"5201108":"https://..."}`. Anything else (or not https) is ignored. */
export function parseIssnetUrlOverrides(
  raw: string | undefined,
): Record<string, string> {
  const parsed = parseJsonObject(raw);
  return Object.fromEntries(
    Object.entries(parsed).filter(
      (entry): entry is [string, string] =>
        /^\d{7}$/.test(entry[0]) &&
        typeof entry[1] === 'string' &&
        /^https:\/\//.test(entry[1]),
    ),
  );
}

function parseJsonObject(raw: string | undefined): Record<string, unknown> {
  if (!raw?.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export type NfseChannel = 'national' | 'issnet';

/** `opSimpNac` of the DPS: 1 = not in the Simples, 2 = MEI, 3 = Simples Nacional ME/EPP. */
export function channelForIssuer(
  municipalityCode: string | undefined,
  opSimpNac: number,
): NfseChannel {
  return issnetMunicipality(municipalityCode) && opSimpNac === 1
    ? 'issnet'
    : 'national';
}

/**
 * The access key starts with the city (7 digits) and the environment that generated the note
 * (8th digit: 1 = the city's own system, 2 = Sefin Nacional). A note of Goiânia or Anápolis made by
 * the city's system is cancelled there; one made by the Sefin (MEI, Simples) is cancelled at the Sefin.
 */
export function channelForAccessKey(
  accessKey: string | undefined,
): NfseChannel {
  if (!accessKey || accessKey.length < 8) return 'national';
  return issnetMunicipality(accessKey.slice(0, 7)) &&
    accessKey.charAt(7) === '1'
    ? 'issnet'
    : 'national';
}
