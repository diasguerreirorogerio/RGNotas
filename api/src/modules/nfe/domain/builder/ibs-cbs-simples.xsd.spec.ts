import { XMLParser } from 'fast-xml-parser';
import { XmllintSchemaValidator } from '@/infra/external/nfe/sefaz/schema-validator';
import { withStructuralSignature } from '@/infra/external/nfe/sefaz/xml-signer';
import { buildNfceDraft } from '@/modules/nfce/domain/nfce-draft';
import { buildDraft, type NfeIssuer } from '../nfe-draft';
import type { NfeInput } from '../nfe-input';
import {
  SETTINGS,
  inputFixture,
  issuerFixture,
} from '../../testing/draft-fixture';
import { NfeIbsCbsRatesUnknownError } from './ibs-cbs-simples.group';
import { NfeXmlBuilder } from './nfe-xml-builder';

/** NT 2026.005 item 2.3, "Simples Nacional sem Regime Regular do IBS/CBS" (CRT 1). */
const schema = new XmllintSchemaValidator();
const SIMPLES = { cAtivSN: '01' as const, pIBSSN: '0.1000', pCBSSN: '0.9000' };

/** Two items: 2 x 10.00 with 1.00 off and 0.50 freight; 3 x 33.33. */
const INPUT: NfeInput = inputFixture({
  items: [
    { ...inputFixture().items[0], discount: 1, freight: 0.5 },
    {
      ...inputFixture().items[0],
      code: 'SKU2',
      quantity: 3,
      unitPrice: 33.33,
    },
  ],
  payments: [{ tPag: '17', amount: 119.49 }],
});

const build = (
  issuer: Partial<NfeIssuer>,
  tpAmb: 1 | 2 = 2,
  input: NfeInput = INPUT,
  issuedAt = '2026-12-02T10:00:00-03:00',
  cbsRatesByYear: Record<string, string> = {},
) =>
  NfeXmlBuilder.for(buildDraft(input, issuerFixture(issuer), SETTINGS, 'test'))
    .withNumber(1, 10)
    .withCnf('12345678')
    .withIssuedAt(issuedAt)
    .withVerProc('RGNotas 0.0.1')
    .withTpAmb(tpAmb)
    .withCbsRates(cbsRatesByYear)
    .build();

type Parsed = {
  NFe: {
    infNFe: {
      det: Array<{
        prod: Record<string, string>;
        imposto: { IBSCBS?: Record<string, unknown> };
      }>;
      total: { IBSCBSTot?: Record<string, unknown> };
    };
  };
};
const parse = (xml: string) =>
  new XMLParser({ parseTagValue: false, isArray: (n) => n === 'det' }).parse(
    xml,
  ) as Parsed;

const passesXsd = async (built: { xml: string; referenceTag: 'infNFe' }) =>
  expect(
    await schema.validate(
      withStructuralSignature(built.xml, built.referenceTag),
      'nfe',
    ),
  ).toEqual({ ok: true });

describe('IBS/CBS of the Simples Nacional in the XML (NT 2026.005)', () => {
  it('CRT 1 turned on: cAtivSN, IBSCBS with gTribSN and the totals, and it passes the XSD', async () => {
    const built = build({ crt: 1, ibsCbsSimples: SIMPLES });
    const { det, total } = parse(built.xml).NFe.infNFe;
    expect(det.map((d) => d.prod.cAtivSN)).toEqual(['01', '01']);
    // Item 1: 20.00 - 1.00 + 0.50 = 19.50 -> IBS 0.0195 (0.02), CBS 0.1755 (0.18).
    // CST 000 requires gIBSCBS (SEFAZ 1022) with the 2026 rates (SEFAZ 1026: IBS UF 0.1%,
    // IBS Municipal 0%, CBS 0.9%): 19.50 -> IBS UF 0.0195 (0.02), CBS 0.1755 (0.18).
    expect(det[0].imposto.IBSCBS).toEqual({
      CST: '000',
      cClassTrib: '000001',
      gIBSCBS: {
        vBC: '19.50',
        gIBSUF: { pIBSUF: '0.10', vIBSUF: '0.02' },
        gIBSMun: { pIBSMun: '0.00', vIBSMun: '0.00' },
        vIBS: '0.02',
        gCBS: { pCBS: '0.90', vCBS: '0.18' },
      },
      gTribSN: {
        gIBSSN: { pIBSSN: '0.1000', vIBSSN: '0.02' },
        gCBSSN: { pCBSSN: '0.9000', vCBSSN: '0.18' },
      },
    });
    // Item 2: 99.99 -> IBS 0.09999 (0.10), CBS 0.89991 (0.90).
    expect(det[1].imposto.IBSCBS).toMatchObject({
      gTribSN: {
        gIBSSN: { vIBSSN: '0.10' },
        gCBSSN: { vCBSSN: '0.90' },
      },
    });
    // The totals are the sums of the items (rejections 1076, 1080, 1085, 1277 and 1284).
    expect(total.IBSCBSTot).toEqual({
      vBCIBSCBS: '119.49',
      gIBS: {
        gIBSUF: { vDif: '0.00', vDevTrib: '0.00', vIBSUF: '0.12' },
        gIBSMun: { vDif: '0.00', vDevTrib: '0.00', vIBSMun: '0.00' },
        vIBS: '0.12',
        vCredPres: '0.00',
        vCredPresCondSus: '0.00',
      },
      gCBS: {
        vDif: '0.00',
        vDevTrib: '0.00',
        vCBS: '1.08',
        vCredPres: '0.00',
        vCredPresCondSus: '0.00',
      },
      gTribSN: { vIBSSN: '0.12', vCBSSN: '1.08' },
    });
    expect(built.xml).not.toContain('tpRegimeIBSCBS');
    await passesXsd(built);
  });

  it('the NFC-e (model 65) gets the same groups and passes the XSD', async () => {
    const built = NfeXmlBuilder.for(
      buildNfceDraft(
        {
          companyId: INPUT.companyId,
          items: INPUT.items,
          payments: [{ tPag: '17', amount: 119.49 }],
        },
        issuerFixture({ crt: 1, ibsCbsSimples: SIMPLES }),
        SETTINGS,
        'test',
      ),
    )
      .withNumber(1, 10)
      .withCnf('12345678')
      .withIssuedAt('2026-12-02T10:00:00-03:00')
      .withVerProc('RGNotas 0.0.1')
      .withSupplement({
        qrCodeBase: 'https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode',
        urlChave: 'https://www.homologacao.nfce.fazenda.sp.gov.br/consulta',
      })
      .build();
    const { det, total } = parse(built.xml).NFe.infNFe;
    expect(det[0].imposto.IBSCBS).toBeDefined();
    expect(total.IBSCBSTot).toBeDefined();
    await passesXsd(built);
  });

  it('the MEI (CRT 4) never informs the IBSCBS group, even with the switch on', async () => {
    const built = build({ crt: 4, ibsCbsSimples: SIMPLES });
    expect(built.xml).not.toContain('IBSCBS');
    expect(built.xml).not.toContain('cAtivSN');
    await passesXsd(built);
  });

  it('turned off, the XML is the same as before', () => {
    const off = build({ crt: 1, ibsCbsSimples: null });
    expect(off.xml).not.toContain('IBSCBS');
    expect(off.xml).not.toContain('cAtivSN');
    expect(off.xml).toBe(build({ crt: 1 }).xml);
  });

  it('stays out of production (tpAmb 1) for now', () => {
    const built = build({ crt: 1, ibsCbsSimples: SIMPLES }, 1);
    expect(built.xml).not.toContain('IBSCBS');
    expect(built.xml).not.toContain('cAtivSN');
  });

  it('refuses a year whose gIBSCBS rates are not known yet, instead of a SEFAZ rejection', () => {
    expect(() =>
      build(
        { crt: 1, ibsCbsSimples: SIMPLES },
        2,
        INPUT,
        '2027-01-04T10:00:00-03:00',
      ),
    ).toThrow(NfeIbsCbsRatesUnknownError);
  });

  it('2027: IBS 0.05% + 0.05% and the CBS from the settings, and it passes the XSD', async () => {
    const built = build(
      { crt: 1, ibsCbsSimples: SIMPLES },
      2,
      INPUT,
      '2027-01-04T10:00:00-03:00',
      { '2027': '11.2' },
    );
    const { det, total } = parse(built.xml).NFe.infNFe;
    // Item 1: 19.50 -> IBS UF 0.00975 (0.01), IBS Mun 0.00975 (0.01), CBS 2.184 (2.18).
    expect(det[0].imposto.IBSCBS).toMatchObject({
      gIBSCBS: {
        vBC: '19.50',
        gIBSUF: { pIBSUF: '0.05', vIBSUF: '0.01' },
        gIBSMun: { pIBSMun: '0.05', vIBSMun: '0.01' },
        vIBS: '0.02',
        gCBS: { pCBS: '11.20', vCBS: '2.18' },
      },
      gTribSN: {
        gIBSSN: { pIBSSN: '0.1000', vIBSSN: '0.02' },
        gCBSSN: { pCBSSN: '0.9000', vCBSSN: '0.18' },
      },
    });
    // Item 2: 99.99 -> 0.05, 0.05 and 11.19888 (11.20).
    expect(total.IBSCBSTot).toMatchObject({
      vBCIBSCBS: '119.49',
      gIBS: {
        gIBSUF: { vIBSUF: '0.06' },
        gIBSMun: { vIBSMun: '0.06' },
        vIBS: '0.12',
      },
      gCBS: { vCBS: '13.38' },
      gTribSN: { vIBSSN: '0.12', vCBSSN: '1.08' },
    });
    await passesXsd(built);
  });

  it('the CBS of 2027 does not serve another year', () => {
    expect(() =>
      build(
        { crt: 1, ibsCbsSimples: SIMPLES },
        2,
        INPUT,
        '2029-01-04T10:00:00-03:00',
        { '2027': '11.2' },
      ),
    ).toThrow(NfeIbsCbsRatesUnknownError);
  });

  it('uses the activity code of the company', () => {
    const built = build({
      crt: 1,
      ibsCbsSimples: { ...SIMPLES, cAtivSN: '02' },
    });
    expect(parse(built.xml).NFe.infNFe.det.map((d) => d.prod.cAtivSN)).toEqual([
      '02',
      '02',
    ]);
  });
});
