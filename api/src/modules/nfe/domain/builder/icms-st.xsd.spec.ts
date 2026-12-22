import { XMLParser } from 'fast-xml-parser';
import { runValidators } from '@/modules/fiscal-core/application/emission-pipeline';
import { XmllintSchemaValidator } from '@/infra/external/nfe/sefaz/schema-validator';
import { withStructuralSignature } from '@/infra/external/nfe/sefaz/xml-signer';
import { ProductFiscalService } from '../../application/fiscal/product-fiscal.service';
import { SETTINGS, issuerFixture } from '../../testing/draft-fixture';
import { fixtureIbptTable } from '../../testing/ibpt-fixture';
import { buildDraft, type NfeDraft } from '../nfe-draft';
import type { NfeInput, NfeItemTaxInput } from '../nfe-input';
import { NFE_PRE_SEND_VALIDATORS } from '../validators';
import { NfeXmlBuilder } from './nfe-xml-builder';
import { SIMPLES_102 } from './__fixtures__/inputs';

/** ICMS-ST charged by the issuer: CSOSN 201/202 (Simples) and CST 10 (regime normal), NF-e 4.00 XSD. */
const schema = new XmllintSchemaValidator();
const service = new ProductFiscalService(fixtureIbptTable());

const ST = { pMVAST: 40, pICMSST: 19, pICMS: 12 };

/** One item of 2 x 10.00 = 20.00 (the fixture), with the payment adjusted to the new vNF. */
const inputWith = (tax: NfeItemTaxInput, pay: number): NfeInput => ({
  ...SIMPLES_102,
  items: [{ ...SIMPLES_102.items[0], tax }],
  payments: [{ tPag: '01', amount: pay }],
});

const vProdOf = () => {
  const item = SIMPLES_102.items[0];
  return Math.round(item.quantity * item.unitPrice * 100) / 100;
};

async function simples(input: NfeInput, pCredSN: string | null = '2.0000') {
  const built = buildDraft(input, issuerFixture(), SETTINGS, 'test');
  const issues = await runValidators(NFE_PRE_SEND_VALIDATORS, built, {
    environment: 'test',
  });
  return {
    issues,
    draft: issues.length
      ? null
      : (
          await service.enrich(built, input.items, {
            pCredSN,
          })
        ).draft,
  };
}

const xmlOf = (draft: NfeDraft) =>
  NfeXmlBuilder.for(draft)
    .withNumber(1, 10)
    .withCnf('12345678')
    .withIssuedAt('2026-12-21T10:00:00-03:00')
    .withVerProc('RGNotas 0.0.1')
    .build();

const valid = async (built: ReturnType<typeof xmlOf>) =>
  schema.validate(
    withStructuralSignature(built.xml, built.referenceTag),
    'nfe',
  );

type Group = Record<string, Record<string, string>>;
const parse = (xml: string) => {
  const infNFe = (
    new XMLParser({ parseTagValue: false }).parse(xml) as {
      NFe: {
        infNFe: {
          det: { imposto: { ICMS: Group } };
          total: { ICMSTot: Record<string, string> };
        };
      };
    }
  ).NFe.infNFe;
  return { icms: infNFe.det.imposto.ICMS, totals: infNFe.total.ICMSTot };
};

/** The expected ST of the fixture item: base x 1.4 x 19% - base x 12%. */
const expectedSt = () => {
  const base = vProdOf();
  const stBase = Math.round(base * 1.4 * 100) / 100;
  return {
    vBCST: stBase.toFixed(2),
    vICMSST: (
      Math.round(stBase * 19) / 100 -
      Math.round(base * 12) / 100
    ).toFixed(2),
  };
};

describe('ICMS-ST charged by the issuer', () => {
  it('CSOSN 202: ICMSSN202, vST in the totals and in vNF; valid XSD', async () => {
    const st = expectedSt();
    const vNF = vProdOf() + Number(st.vICMSST);
    const { issues, draft } = await simples(
      inputWith({ csosn: '202', ...ST }, Number(vNF.toFixed(2))),
    );
    expect(issues).toEqual([]);
    const built = xmlOf(draft!);
    const { icms, totals } = parse(built.xml);
    expect(icms.ICMSSN202).toEqual({
      orig: '0',
      CSOSN: '202',
      modBCST: '4',
      pMVAST: '40.0000',
      vBCST: st.vBCST,
      pICMSST: '19.0000',
      vICMSST: st.vICMSST,
    });
    expect(totals).toMatchObject({
      vBCST: st.vBCST,
      vST: st.vICMSST,
      vNF: vNF.toFixed(2),
    });
    // The stored calc keeps the ST, so a later attempt builds the same XML.
    expect(draft!.items[0].calc?.icmsSt?.vICMSST).toBe(st.vICMSST);
    expect(await valid(built)).toEqual({ ok: true });
  });

  it('CSOSN 201 carries the credit after the ST; valid XSD', async () => {
    const st = expectedSt();
    const vNF = vProdOf() + Number(st.vICMSST);
    const { draft } = await simples(
      inputWith({ csosn: '201', ...ST }, Number(vNF.toFixed(2))),
    );
    const built = xmlOf(draft!);
    const group = parse(built.xml).icms.ICMSSN201;
    expect(group).toMatchObject({
      CSOSN: '201',
      vICMSST: st.vICMSST,
      pCredSN: '2.0000',
    });
    expect(Object.keys(group).slice(-2)).toEqual(['pCredSN', 'vCredICMSSN']);
    expect(await valid(built)).toEqual({ ok: true });
  });

  it('CST 10 of the regime normal: ICMS10 with the ICMS of the operation and the ST; valid XSD', async () => {
    const st = expectedSt();
    const vNF = vProdOf() + Number(st.vICMSST);
    const input: NfeInput = inputWith(
      {
        cst: '10',
        ...ST,
        pisCst: '01',
        cofinsCst: '01',
        pPIS: 0.65,
        pCOFINS: 3,
      },
      Number(vNF.toFixed(2)),
    );
    const settings = {
      ...SETTINGS,
      crt: 3 as const,
      defaultIcmsCst: '00' as const,
      defaultPisCst: '01',
      defaultCofinsCst: '01',
    };
    const built = buildDraft(
      input,
      issuerFixture({ crt: 3 }),
      settings,
      'test',
    );
    expect(
      await runValidators(NFE_PRE_SEND_VALIDATORS, built, {
        environment: 'test',
      }),
    ).toEqual([]);
    const draft = (
      await service.enrich(built, input.items, {
        pCredSN: null,
        pICMS: null,
        pPIS: null,
        pCOFINS: null,
      })
    ).draft;
    const xml = xmlOf(draft);
    expect(parse(xml.xml).icms.ICMS10).toMatchObject({
      CST: '10',
      pICMS: '12.0000',
      vICMS: (Math.round(vProdOf() * 12) / 100).toFixed(2),
      modBCST: '4',
      vBCST: st.vBCST,
      vICMSST: st.vICMSST,
    });
    expect(await valid(xml)).toEqual({ ok: true });
  });

  it('without the rates the note is refused with ICMS_ST_RATES_REQUIRED', async () => {
    const { issues } = await simples(
      inputWith({ csosn: '202', pMVAST: 40 }, vProdOf()),
    );
    expect(issues.map((issue) => issue.code)).toContain(
      'ICMS_ST_RATES_REQUIRED',
    );
  });

  it('the payments must include the ST (vNF)', async () => {
    const { issues } = await simples(
      inputWith({ csosn: '202', ...ST }, vProdOf()),
    );
    expect(issues.map((issue) => issue.code)).toContain(
      'PAYMENTS_TOTAL_MISMATCH',
    );
  });
});
