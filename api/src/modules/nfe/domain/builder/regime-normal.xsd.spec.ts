import { XMLParser } from 'fast-xml-parser';
import { runValidators } from '@/modules/fiscal-core/application/emission-pipeline';
import { XmllintSchemaValidator } from '@/infra/external/nfe/sefaz/schema-validator';
import { withStructuralSignature } from '@/infra/external/nfe/sefaz/xml-signer';
import { ProductFiscalService } from '../../application/fiscal/product-fiscal.service';
import { SETTINGS, issuerFixture } from '../../testing/draft-fixture';
import { fixtureIbptTable } from '../../testing/ibpt-fixture';
import { toDanfeView } from '../../infra/danfe/danfe-view';
import { buildDraft, type NfeDraft } from '../nfe-draft';
import type { NfeInput, NfeItemInput, NfeItemTaxInput } from '../nfe-input';
import { NFE_PRE_SEND_VALIDATORS } from '../validators';
import { NfeXmlBuilder } from './nfe-xml-builder';
import { SIMPLES_102 } from './__fixtures__/inputs';

/** NF-e of the regime normal (CRT 3, Lucro Presumido or Real): ICMS by CST, PIS/COFINS by rate. */
const schema = new XmllintSchemaValidator();
const service = new ProductFiscalService(fixtureIbptTable());

const NORMAL_SETTINGS = {
  ...SETTINGS,
  crt: 3 as const,
  defaultIcmsCst: '00' as const,
  defaultPisCst: '01',
  defaultCofinsCst: '01',
};
const RATES = {
  pCredSN: null,
  pICMS: '18.0000',
  pPIS: '0.6500',
  pCOFINS: '3.0000',
};

const itemWith = (tax: NfeItemTaxInput): NfeItemInput => ({
  ...SIMPLES_102.items[0],
  tax,
});
const inputWith = (...taxes: NfeItemTaxInput[]): NfeInput => ({
  ...SIMPLES_102,
  items: taxes.map(itemWith),
});

async function draftOf(
  input: NfeInput,
  rates: typeof RATES = RATES,
): Promise<NfeDraft> {
  const built = buildDraft(
    input,
    issuerFixture({ crt: 3 }),
    NORMAL_SETTINGS,
    'test',
  );
  return (await service.enrich(built, input.items, rates)).draft;
}

const xmlOf = (draft: NfeDraft) =>
  NfeXmlBuilder.for(draft)
    .withNumber(1, 10)
    .withCnf('12345678')
    .withIssuedAt('2026-11-26T10:00:00-03:00')
    .withVerProc('RGNotas 0.0.1')
    .build();

const valid = async (built: ReturnType<typeof xmlOf>) =>
  schema.validate(
    withStructuralSignature(built.xml, built.referenceTag),
    'nfe',
  );

type Imposto = Record<string, Record<string, Record<string, string>>>;
const parse = (xml: string) =>
  new XMLParser({ parseTagValue: false }).parse(xml) as {
    NFe: {
      infNFe: {
        emit: { CRT: string };
        det: { imposto: Imposto } | { imposto: Imposto }[];
        total: { ICMSTot: Record<string, string> };
      };
    };
  };
const detsOf = (xml: string) => {
  const det = parse(xml).NFe.infNFe.det;
  return Array.isArray(det) ? det : [det];
};

describe('NF-e of the regime normal (CRT 3) against the NF-e 4.00 XSD', () => {
  it('CST 00 with PIS/COFINS by rate: groups, totals and CRT 3; valid XSD', async () => {
    const draft = await draftOf(inputWith({}));
    expect(
      await runValidators(NFE_PRE_SEND_VALIDATORS, draft, {
        environment: 'test',
      }),
    ).toEqual([]);
    const built = xmlOf(draft);
    const { infNFe } = parse(built.xml).NFe;
    expect(infNFe.emit.CRT).toBe('3');
    const [det] = detsOf(built.xml);
    // 2 x 10.00 = 20.00: ICMS 18% = 3.60, PIS 0.65% = 0.13, COFINS 3% = 0.60.
    expect(det.imposto.ICMS.ICMS00).toEqual({
      orig: '0',
      CST: '00',
      modBC: '3',
      vBC: '20.00',
      pICMS: '18.0000',
      vICMS: '3.60',
    });
    expect(det.imposto.PIS.PISAliq).toEqual({
      CST: '01',
      vBC: '20.00',
      pPIS: '0.6500',
      vPIS: '0.13',
    });
    expect(det.imposto.COFINS.COFINSAliq).toEqual({
      CST: '01',
      vBC: '20.00',
      pCOFINS: '3.0000',
      vCOFINS: '0.60',
    });
    expect(infNFe.total.ICMSTot).toMatchObject({
      vBC: '20.00',
      vICMS: '3.60',
      vPIS: '0.13',
      vCOFINS: '0.60',
      vNF: '20.00',
    });
    expect(built.xml).not.toContain('CSOSN');
    expect(await valid(built)).toEqual({ ok: true });
    expect(toDanfeView(built.xml).emitter.crt).toBe('3 - REGIME NORMAL');
  });

  it('one item of each CST (20, 40, 41, 50, 51, 60, 90) and PIS/COFINS NT and Outr pass the XSD', async () => {
    const draft = await draftOf(
      inputWith(
        { cst: '20', pRedBC: 33.33 },
        { cst: '40', pisCst: '06', cofinsCst: '06' },
        { cst: '41', pisCst: '04', cofinsCst: '04' },
        { cst: '50', pisCst: '49', cofinsCst: '49' },
        { cst: '51', pisCst: '99', cofinsCst: '99', pPIS: 0.65, pCOFINS: 3 },
        {
          cst: '60',
          vBCSTRet: 20,
          pST: 18,
          vICMSSTRet: 3.6,
        },
        { cst: '90' },
      ),
    );
    const built = xmlOf(draft);
    const dets = detsOf(built.xml);
    expect(Object.keys(dets[0].imposto.ICMS)).toEqual(['ICMS20']);
    expect(dets[0].imposto.ICMS.ICMS20).toMatchObject({
      pRedBC: '33.3300',
      vBC: '13.33',
      vICMS: '2.40',
    });
    expect(dets[1].imposto.ICMS.ICMS40).toEqual({ orig: '0', CST: '40' });
    expect(dets[1].imposto.PIS.PISNT).toEqual({ CST: '06' });
    expect(dets[2].imposto.ICMS.ICMS40).toEqual({ orig: '0', CST: '41' });
    expect(dets[3].imposto.ICMS.ICMS40).toEqual({ orig: '0', CST: '50' });
    expect(dets[3].imposto.PIS.PISOutr).toEqual({
      CST: '49',
      vBC: '0.00',
      pPIS: '0.0000',
      vPIS: '0.00',
    });
    expect(dets[4].imposto.ICMS.ICMS51).toEqual({ orig: '0', CST: '51' });
    expect(dets[4].imposto.COFINS.COFINSOutr).toMatchObject({
      CST: '99',
      vBC: '20.00',
      vCOFINS: '0.60',
    });
    expect(dets[5].imposto.ICMS.ICMS60).toEqual({
      orig: '0',
      CST: '60',
      vBCSTRet: '20.00',
      pST: '18.0000',
      vICMSSTRet: '3.60',
    });
    expect(dets[6].imposto.ICMS.ICMS90).toMatchObject({
      modBC: '3',
      vBC: '20.00',
      vICMS: '3.60',
    });
    // ICMS: 2.40 (CST 20) + 3.60 (CST 90); base 13.33 + 20.00.
    expect(parse(built.xml).NFe.infNFe.total.ICMSTot).toMatchObject({
      vBC: '33.33',
      vICMS: '6.00',
    });
    expect(await valid(built)).toEqual({ ok: true });
  });

  it('CST 90 with no rate goes with origin and CST only and passes the XSD', async () => {
    const draft = await draftOf(inputWith({ cst: '90' }), {
      ...RATES,
      pICMS: null as unknown as string,
    });
    const built = xmlOf(draft);
    expect(detsOf(built.xml)[0].imposto.ICMS.ICMS90).toEqual({
      orig: '0',
      CST: '90',
    });
    expect(await valid(built)).toEqual({ ok: true });
  });

  it('refuses a note without the ICMS rate instead of inventing one', async () => {
    await expect(
      draftOf(inputWith({}), {
        ...RATES,
        pICMS: null as unknown as string,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'NFE_VALIDATION_FAILED',
        details: [expect.objectContaining({ code: 'ICMS_RATE_REQUIRED' })],
      }),
    });
  });

  it('leaves the Simples note exactly as before (CSOSN, zeroed PIS/COFINS, zero totals)', async () => {
    const built = buildDraft(SIMPLES_102, issuerFixture(), SETTINGS, 'test');
    const draft = (
      await service.enrich(built, SIMPLES_102.items, { pCredSN: null })
    ).draft;
    expect(draft.items[0].tax.cst).toBeUndefined();
    expect(draft.items[0].calc?.normal).toBeUndefined();
    const xml = xmlOf(draft).xml;
    expect(xml).toContain('<ICMSSN102><orig>0</orig><CSOSN>102</CSOSN>');
    expect(xml).toContain('<vBC>0.00</vBC><vICMS>0.00</vICMS>');
  });
});
