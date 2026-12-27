export const DEFAULT_DPS_LAYOUT = 'v1.01';
/** Layouts da NT 009 (estrutura do `nt009-r1`), qualquer que seja a versão do esquema. */
export const isNt009Layout = (layout) => layout !== 'v1.01';
/** Atributo `versao` da DPS em cada layout. */
export const dpsVersaoFor = (layout) => layout === 'nt009-v1.02' ? '1.02' : '1.01';
//# sourceMappingURL=layout.js.map