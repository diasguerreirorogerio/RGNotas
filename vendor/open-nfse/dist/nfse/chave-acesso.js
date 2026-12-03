/**
 * Formato da chave de acesso da NFS-e (50 caracteres: o `Id` da NFS-e sem o literal "NFS").
 *
 * Posições (1-based): 1–7 cMun, 8 ambGer, 9 tpInsc (1=CPF, 2=CNPJ), 10–23 inscrição federal
 * (alfanumérica quando CNPJ, IN RFB nº 2.229/2024), 24–36 nNFSe, 37–40 AnoMes, 41–49 código numérico,
 * 50 DV.
 *
 * NT 009 v1.02 (23/10/2026), item 2.17, release 3: as posições 41–49 passam a ser a série da DPS
 * (5 dígitos) e um código aleatório de 4 posições que **pode ter letras**. O formato antigo
 * (9 dígitos) continua casando com este padrão, então as notas emitidas antes seguem aceitas.
 *
 * O padrão TSChaveNFSe do bundle RTC v1.01-20260727 (`[0-9]{6}([0-9A-Z]{14})[0-9]{30}`) não
 * bate com essas posições (recusaria letras do CNPJ nas posições 21–23 e do código aleatório);
 * por isso a lib usa este recorte, que segue o leiaute.
 */
export const REGEX_CHAVE_ACESSO_NFSE = /^[0-9]{8}(?:1[0-9]{14}|2[0-9A-Z]{14})[0-9]{22}[0-9A-Z]{4}[0-9]$/;
//# sourceMappingURL=chave-acesso.js.map