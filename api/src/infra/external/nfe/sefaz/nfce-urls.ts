import type { Uf } from '@/modules/fiscal-core/domain/ports/authority.port';
import { AuthorityNotConfiguredError } from './endpoints';

/** The two URLs a NFC-e carries in `infNFeSupl` (and prints in the DANFCE). */
export interface NfceUrls {
  /** Base of the QR Code; the query (`?p=...`) is appended by the QR builder. */
  qrCode: string;
  /** `urlChave`: consultation by access key, 21 to 85 characters (XSD). */
  urlChave: string;
}

/**
 * Per UF and `tpAmb`. A UF enters only with an official source, next to its row in `ENDPOINTS_65`.
 *
 * SP:
 * - `qrCode` (both environments) and the production `urlChave`: ENCAT, "URL por UF utilizada QR
 *   code" (http://nfce.encat.org/desenvolvedor/qrcode/, read on 2026-11-26) [verificado].
 * - Homologation `urlChave`: ENCAT lists
 *   `https://www.homologacao.nfce.fazenda.sp.gov.br/NFCeConsultaPublica/Paginas/ConsultaQRCode.aspx`,
 *   which has 94 characters and breaks the XSD limit of 85 for `urlChave`. The short `/consulta`
 *   address below is the alternative [não verificado: confirm in the SP homologation roteiro].
 *
 * GO:
 * - `qrCode`: Informe Técnico 2025.003 (new HTTPS `nfeweb` hosts, mandatory since 30/06/2025 in
 *   homologation and 30/08/2025 in production; the old `nfe.sefaz.go.gov.br/nfeweb/...` address is
 *   refused with Rejeição 395). Both hosts answer (checked on 2026-12-02) and match
 *   nfephp-org/sped-nfe `wsnfe_4.00_mod65.xml` (2026-11-23) [verificado].
 * - `urlChave`: nfephp-org/sped-nfe `uri_consulta_nfce.json` (2026-11-23); the production address
 *   redirects to the SEFAZ-GO consultation (checked on 2026-12-02) [verificado em fonte secundária].
 * - QR Code version: sped-nfe marks GO production as QR v2 (with CSC) and homologation as v3. RGNotas
 *   only builds v3 (no CSC), so production must be confirmed before `NFE_PRODUCTION_ENABLED`
 *   **[não verificado]**; homologation uses v3.
 *
 * AM, AP, MG, PA, RS and SC (homologação only, QR Code v3):
 * - `qrCode`: nfephp-org/sped-nfe `wsnfe_4.00_mod65.xml` (the `NfeConsultaQR` of version 300) and
 *   `urlChave`: its `uri_consulta_nfce.json`, both read on 2026-12-18 **[verificado só em fonte
 *   secundária]**: the official Portal da NFC-e was not reachable from the build machine.
 * - No production line: the same source marks every UF's production QR Code as v2 (with CSC), which
 *   RGNotas does not build yet, so production waits for that and for each SEFAZ's confirmation.
 * - The other UFs wait: the same source gives their QR Code (or `urlChave`) as an `http` address,
 *   which the rule below (https only) refuses, and RR's is a bare IP on port 8080. Their SVRS or own
 *   web services are already in `ENDPOINTS_65`; each needs its https address confirmed by its SEFAZ.
 */
export const NFCE_URLS: Partial<Record<Uf, Partial<Record<1 | 2, NfceUrls>>>> =
  {
    GO: {
      2: {
        qrCode:
          'https://nfewebhomolog.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe',
        urlChave:
          'www.nfce.go.gov.br/post/ver/214413/consulta-nfc-e-homologacao',
      },
      1: {
        qrCode: 'https://nfeweb.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe',
        urlChave: 'www.sefaz.go.gov.br/nfce/consulta',
      },
    },
    SP: {
      2: {
        qrCode: 'https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode',
        urlChave: 'https://www.homologacao.nfce.fazenda.sp.gov.br/consulta',
      },
      1: {
        qrCode: 'https://www.nfce.fazenda.sp.gov.br/qrcode',
        urlChave:
          'https://www.nfce.fazenda.sp.gov.br/NFCeConsultaPublica/Paginas/ConsultaQRCode.aspx',
      },
    },
    AM: {
      2: {
        qrCode:
          'https://sistemas.sefaz.am.gov.br/nfceweb-hom/consultarNFCe.jsp',
        urlChave: 'www.sefaz.am.gov.br/nfce/consulta',
      },
    },
    AP: {
      2: {
        qrCode: 'https://www.sefaz.ap.gov.br/nfcehml/nfce.php',
        urlChave: 'www.sefaz.ap.gov.br/nfce/consulta',
      },
    },
    MG: {
      2: {
        qrCode:
          'https://portalsped.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml',
        urlChave: 'https://hportalsped.fazenda.mg.gov.br/portalnfce',
      },
    },
    PA: {
      2: {
        qrCode:
          'https://appnfc.sefa.pa.gov.br/portal-homologacao/view/consultas/nfce/nfceForm.seam',
        urlChave: 'www.sefa.pa.gov.br/nfce/consulta',
      },
    },
    RS: {
      2: {
        qrCode: 'https://www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx',
        urlChave: 'www.sefaz.rs.gov.br/nfce/consulta',
      },
    },
    SC: {
      2: {
        qrCode: 'https://hom.sat.sef.sc.gov.br/nfce/consulta',
        urlChave: 'https://hom.sat.sef.sc.gov.br/nfce/consulta',
      },
    },
  };

/** Throws `AuthorityNotConfiguredError` for a UF without a line (it cannot emit a NFC-e). */
export function nfceUrlsFor(uf: Uf, tpAmb: 1 | 2): NfceUrls {
  const found = NFCE_URLS[uf]?.[tpAmb];
  if (!found) throw new AuthorityNotConfiguredError(uf, 'NfceUrls', tpAmb);
  return found;
}
