import type { BuildContext, XmlNode } from './context';

/** `NFref`: one `refNFe` per referenced access key, in order; left out when there is none. */
function nfRef(references: string[] | undefined): XmlNode[] | undefined {
  return references && references.length > 0
    ? references.map((key) => ({ refNFe: key }))
    : undefined;
}

/**
 * `ide`: identification. `cDV` is the last digit of the key; `procEmi` is fixed and `tpEmis` follows
 * the contingency. A devolução (finNFe 4) or a complementar (finNFe 2) carries the notes it refers to
 * in `NFref`, the last tag of the group.
 */
export function ideGroup(ctx: BuildContext): XmlNode {
  const { draft } = ctx;
  return {
    cUF: ctx.cUF,
    cNF: ctx.cNF,
    natOp: draft.natOp,
    mod: draft.model,
    serie: ctx.series,
    nNF: ctx.number,
    dhEmi: ctx.dhEmi,
    tpNF: draft.tpNf ?? 1,
    idDest: draft.idDest,
    cMunFG: draft.issuer.address.cityCode,
    tpImp: draft.tpImp,
    tpEmis: ctx.tpEmis,
    cDV: ctx.accessKey.slice(-1),
    tpAmb: ctx.tpAmb,
    finNFe: draft.finNfe,
    indFinal: draft.indFinal,
    indPres: draft.indPres,
    procEmi: 0,
    verProc: ctx.verProc,
    ...(ctx.contingency
      ? { dhCont: ctx.contingency.dhCont, xJust: ctx.contingency.xJust }
      : {}),
    NFref: nfRef(draft.references),
  };
}
