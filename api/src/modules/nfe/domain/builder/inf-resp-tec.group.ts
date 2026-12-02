import type { BuildContext, XmlNode } from './context';

/** `infRespTec`: the software house set in NFE_RESP_TEC_*. No `idCSRT`: that is for NFC-e. */
export function infRespTecGroup(ctx: BuildContext): XmlNode | undefined {
  const tec = ctx.respTec;
  if (!tec) return undefined;
  return {
    CNPJ: tec.cnpj,
    xContato: tec.contact,
    email: tec.email,
    fone: tec.phone,
  };
}
