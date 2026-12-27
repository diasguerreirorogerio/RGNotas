/**
 * Leiaute do XML da DPS.
 *
 * - `v1.01`: leiaute em produção até 06/12/2026 (NT 004 v2.0, XSD 20260727). Default.
 * - `nt009-r1`: NT 009 release 1 (XSD 20261124, Produção Restrita; Produção em 07/12/2026):
 *   `finNFSe` e `indDest`/`dest` em `infDPS`, `CST`/`cClassTrib` direto em `IBSCBS/valores/trib`, `vDedRed` → `vAjusteBC`.
 * - `nt009-v1.02`: o mesmo XML do `nt009-r1` com `versao="1.02"`, validado contra os esquemas oficiais
 *   v1.02 de 08/12/2026 (chave da NFS-e com série da DPS + código alfanumérico, `emitRepres` opcional).
 *   Os eventos (cancelamento, substituição) continuam em `versao="1.01"`.
 */
export type DpsLayout = 'v1.01' | 'nt009-r1' | 'nt009-v1.02';
export declare const DEFAULT_DPS_LAYOUT: DpsLayout;
/** Layouts da NT 009 (estrutura do `nt009-r1`), qualquer que seja a versão do esquema. */
export declare const isNt009Layout: (layout: DpsLayout) => boolean;
/** Atributo `versao` da DPS em cada layout. */
export declare const dpsVersaoFor: (layout: DpsLayout) => string;
//# sourceMappingURL=layout.d.ts.map