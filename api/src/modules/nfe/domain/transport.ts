/**
 * The `transp` group of the NF-e: who pays the freight (`modFrete`), the carrier, the vehicle and
 * the volumes. The NFC-e never carries freight: it is always `modFrete` 9.
 */

/**
 * 0 by the sender (CIF), 1 by the recipient (FOB), 2 by a third party, 3 own transport of the sender,
 * 4 own transport of the recipient, 9 no transport.
 */
export type NfeFreightMode = 0 | 1 | 2 | 3 | 4 | 9;

export const NFE_FREIGHT_MODES: readonly NfeFreightMode[] = [0, 1, 2, 3, 4, 9];

export interface NfeCarrier {
  /** CPF (11) or CNPJ (14, alphanumeric allowed), without punctuation. */
  taxId: string | null;
  name: string | null;
  /** Digits, or ISENTO. */
  stateRegistration: string | null;
  /** Street, number and district in one line (`xEnder`). */
  address: string | null;
  city: string | null;
  state: string | null;
}

export interface NfeVehicle {
  /** Uppercase letters and digits, without hyphen. */
  plate: string;
  state: string | null;
  /** Registro Nacional de Transportadores Rodoviários de Carga. */
  rntc: string | null;
}

export interface NfeVolume {
  quantity: number | null;
  species: string | null;
  brand: string | null;
  numbering: string | null;
  /** Kilograms, 3 decimals as text. */
  netWeight: string | null;
  grossWeight: string | null;
}

export interface NfeTransport {
  modFrete: NfeFreightMode;
  carrier?: NfeCarrier | null;
  vehicle?: NfeVehicle | null;
  volumes?: NfeVolume[];
}

export const NO_TRANSPORT: NfeTransport = { modFrete: 9 };

/** What the customer sends: everything optional but the mode. */
export interface NfeTransportInput {
  modFrete: number;
  carrier?: Partial<Record<keyof NfeCarrier, string | null>> | null;
  vehicle?: {
    plate: string;
    state?: string | null;
    rntc?: string | null;
  } | null;
  volumes?: Array<{
    quantity?: number | null;
    species?: string | null;
    brand?: string | null;
    numbering?: string | null;
    netWeight?: number | null;
    grossWeight?: number | null;
  }>;
}

const orNull = (value: string | null | undefined): string | null => {
  const text = value?.trim();
  return text ? text : null;
};
const taxIdOf = (value: string | null | undefined): string | null =>
  orNull(value?.replace(/[.\s/-]/g, '').toUpperCase());
const weightOf = (value: number | null | undefined): string | null =>
  value === null || value === undefined ? null : value.toFixed(3);

/** Normalizes what the customer sent; an empty carrier or vehicle is left out. */
export function transportOf(
  input: NfeTransportInput | null | undefined,
): NfeTransport {
  if (!input) return NO_TRANSPORT;
  const modFrete = input.modFrete as NfeFreightMode;
  const carrier: NfeCarrier | null = input.carrier
    ? {
        taxId: taxIdOf(input.carrier.taxId),
        name: orNull(input.carrier.name),
        stateRegistration: orNull(
          input.carrier.stateRegistration
            ?.replace(/[.\s/-]/g, '')
            .toUpperCase(),
        ),
        address: orNull(input.carrier.address),
        city: orNull(input.carrier.city),
        state: orNull(input.carrier.state)?.toUpperCase() ?? null,
      }
    : null;
  const hasCarrier =
    carrier !== null && Object.values(carrier).some((v) => v !== null);
  const plate = input.vehicle?.plate
    ?.replace(/[\s-]/g, '')
    .toUpperCase()
    .trim();
  const vehicle: NfeVehicle | null =
    input.vehicle && plate
      ? {
          plate,
          state: orNull(input.vehicle.state)?.toUpperCase() ?? null,
          rntc: orNull(input.vehicle.rntc),
        }
      : null;
  const volumes: NfeVolume[] = (input.volumes ?? [])
    .map((v) => ({
      quantity: v.quantity ?? null,
      species: orNull(v.species),
      brand: orNull(v.brand),
      numbering: orNull(v.numbering),
      netWeight: weightOf(v.netWeight),
      grossWeight: weightOf(v.grossWeight),
    }))
    .filter((v) => Object.values(v).some((x) => x !== null));
  return {
    modFrete,
    ...(hasCarrier ? { carrier } : {}),
    ...(vehicle ? { vehicle } : {}),
    ...(volumes.length ? { volumes } : {}),
  };
}

/** Reads a stored `transport` column; anything unexpected is no transport. */
export function storedTransport(value: unknown): NfeTransport {
  if (!value || typeof value !== 'object') return NO_TRANSPORT;
  const raw = value as Partial<NfeTransport>;
  const modFrete = NFE_FREIGHT_MODES.includes(raw.modFrete as NfeFreightMode)
    ? (raw.modFrete as NfeFreightMode)
    : 9;
  return {
    modFrete,
    ...(raw.carrier ? { carrier: raw.carrier } : {}),
    ...(raw.vehicle ? { vehicle: raw.vehicle } : {}),
    ...(raw.volumes?.length ? { volumes: raw.volumes } : {}),
  };
}

/** The input that rebuilds this transport (to repeat a note). */
export function transportInputOf(transport: NfeTransport): NfeTransportInput {
  return {
    modFrete: transport.modFrete,
    ...(transport.carrier ? { carrier: { ...transport.carrier } } : {}),
    ...(transport.vehicle ? { vehicle: { ...transport.vehicle } } : {}),
    ...(transport.volumes?.length
      ? {
          volumes: transport.volumes.map((v) => ({
            quantity: v.quantity,
            species: v.species,
            brand: v.brand,
            numbering: v.numbering,
            netWeight: v.netWeight === null ? null : Number(v.netWeight),
            grossWeight: v.grossWeight === null ? null : Number(v.grossWeight),
          })),
        }
      : {}),
  };
}
