import { NO_TRANSPORT, type NfeTransport } from '../transport';
import type { BuildContext, XmlNode } from './context';

/** `transporta`, in the order of the layout: CNPJ or CPF, `xNome`, `IE`, `xEnder`, `xMun`, `UF`. */
function carrierNode(
  carrier: NonNullable<NfeTransport['carrier']>,
): XmlNode | undefined {
  const node: XmlNode = {
    ...(carrier.taxId
      ? carrier.taxId.length === 11
        ? { CPF: carrier.taxId }
        : { CNPJ: carrier.taxId }
      : {}),
    xNome: carrier.name ?? undefined,
    IE: carrier.stateRegistration ?? undefined,
    xEnder: carrier.address ?? undefined,
    xMun: carrier.city ?? undefined,
    UF: carrier.state ?? undefined,
  };
  return Object.values(node).some((v) => v !== undefined) ? node : undefined;
}

/**
 * `transp`: the freight mode, then the carrier, the vehicle (`veicTransp`) and the volumes (`vol`).
 * The NFC-e and any draft without transport data send `modFrete` 9 alone.
 */
export function transpGroup(ctx: BuildContext): XmlNode {
  const transport: NfeTransport =
    ctx.draft.model === 65
      ? NO_TRANSPORT
      : (ctx.draft.transport ?? NO_TRANSPORT);
  const { carrier, vehicle, volumes } = transport;
  return {
    modFrete: transport.modFrete,
    transporta: carrier ? carrierNode(carrier) : undefined,
    veicTransp: vehicle
      ? {
          placa: vehicle.plate,
          UF: vehicle.state ?? undefined,
          RNTC: vehicle.rntc ?? undefined,
        }
      : undefined,
    vol: volumes?.length
      ? volumes.map((v) => ({
          qVol: v.quantity === null ? undefined : String(v.quantity),
          esp: v.species ?? undefined,
          marca: v.brand ?? undefined,
          nVol: v.numbering ?? undefined,
          pesoL: v.netWeight ?? undefined,
          pesoB: v.grossWeight ?? undefined,
        }))
      : undefined,
  };
}
