import type { TipoAmbiente } from '../ambiente.js';
import type {
  DPS,
  Emitente,
  IdentificadorEmitente,
  InfoPrestador,
  NFSe,
  Signature,
  ValoresNFSe,
} from '../nfse/domain.js';
import { AmbienteGerador, SituacaoNfse, TipoEmissao } from '../nfse/enums.js';

/** Chave de acesso sintética de 50 dígitos. Deterministicamente única por sequential. */
export function synthChaveAcesso(sequential: number, cnpj: string): string {
  // Segue o leiaute da chave (ver `nfse/chave-acesso.ts`): cMun fake 2111300 + ambGer 2 +
  // tpInsc 2 (CNPJ) + CNPJ(14) + nNFSe(13) + AnoMes(4) + série 00001 + código 0000 + DV 0.
  const now = new Date();
  const anoMes = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const cnpjPad = cnpj.toUpperCase().replace(/[^0-9A-Z]/g, '').padStart(14, '0').slice(0, 14);
  const seq = String(sequential).padStart(13, '0').slice(-13);
  return `211130022${cnpjPad}${seq}${anoMes}0000100000`;
}

/**
 * Constrói um `NFSe` sintético mínimo a partir de uma DPS e uma chaveAcesso.
 * Preserva todos os campos da DPS originais (util pra consumers que inspecionam
 * `nfse.infNFSe.DPS.infDPS.*` em testes).
 */
// `_ambiente` não é usado (o RTC não tem `tpAmb` em `infNFSe`) — mantido na
// assinatura por compatibilidade: `synthNfse` é público em open-nfse/testing.
export function synthNfse(dps: DPS, chaveAcesso: string, _ambiente: TipoAmbiente): NFSe {
  const descServ = dps.infDPS.serv.cServ.xDescServ;
  return {
    versao: '1.01',
    infNFSe: {
      Id: `NFS${chaveAcesso}`,
      chaveAcesso,
      xLocEmi: 'Cidade Fake',
      xLocPrestacao: 'Cidade Fake',
      nNFSe: dps.infDPS.nDPS,
      xTribNac: descServ.slice(0, 300),
      verAplic: 'NfseClientFake/0.6',
      ambGer: AmbienteGerador.SefinNacional,
      tpEmis: TipoEmissao.Normal,
      cStat: SituacaoNfse.Gerada,
      dhProc: new Date(),
      nDFSe: String(Date.now()),
      emit: synthEmit(dps),
      valores: synthValoresNFSe(dps),
      DPS: dps,
    },
    signature: synthSignature(),
  };
}

/**
 * O emitente só admite CNPJ/CPF (`TCEmitente`); o prestador pode ter NIF/cNaoNIF.
 * Reaproveita o identificador nacional do prestador e cai num CNPJ fake caso ele
 * seja estrangeiro.
 */
function synthEmitIdentificador(prest: InfoPrestador): IdentificadorEmitente {
  if ('CNPJ' in prest.identificador) return { CNPJ: prest.identificador.CNPJ };
  if ('CPF' in prest.identificador) return { CPF: prest.identificador.CPF };
  return { CNPJ: '00000000000000' };
}

function synthEmit(dps: DPS): Emitente {
  return {
    identificador: synthEmitIdentificador(dps.infDPS.prest),
    xNome: dps.infDPS.prest.xNome ?? 'Emitente Fake',
    enderNac: {
      xLgr: dps.infDPS.prest.end?.xLgr ?? 'Rua Fake',
      nro: dps.infDPS.prest.end?.nro ?? '1',
      xBairro: dps.infDPS.prest.end?.xBairro ?? 'Bairro Fake',
      cMun: dps.infDPS.cLocEmi,
      UF: 'SP' as Emitente['enderNac']['UF'],
      CEP: '00000000',
    },
    ...(dps.infDPS.prest.IM ? { IM: dps.infDPS.prest.IM } : {}),
    ...(dps.infDPS.prest.email ? { email: dps.infDPS.prest.email } : {}),
  };
}

function synthValoresNFSe(dps: DPS): ValoresNFSe {
  const vServ = dps.infDPS.valores.vServPrest.vServ;
  const trib = dps.infDPS.valores.trib;
  const pAliq = trib.tribMun.pAliq ?? 0;
  const vISSQN = Number(((vServ * pAliq) / 100).toFixed(2));
  const vLiq = Number((vServ - vISSQN).toFixed(2));
  return {
    vLiq,
    ...(vISSQN > 0 ? { vISSQN } : {}),
    ...(pAliq > 0 ? { pAliqAplic: pAliq } : {}),
  };
}

function synthSignature(): Signature {
  return {
    signatureValue: 'FAKE_SIG_VALUE',
    digestValue: 'FAKE_DIGEST',
    x509Certificate: 'FAKE_X509',
    referenceUri: '#fake',
  };
}
