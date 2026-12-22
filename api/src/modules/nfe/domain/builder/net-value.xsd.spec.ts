import { XMLParser } from 'fast-xml-parser';
import { XmllintSchemaValidator } from '@/infra/external/nfe/sefaz/schema-validator';
import { withStructuralSignature } from '@/infra/external/nfe/sefaz/xml-signer';
import { ProductFiscalService } from '../../application/fiscal/product-fiscal.service';
import { SETTINGS, issuerFixture } from '../../testing/draft-fixture';
import { fixtureIbptTable } from '../../testing/ibpt-fixture';
import { buildDraft, type NfeDraft } from '../nfe-draft';
import type { NfeInput } from '../nfe-input';
import { NfeXmlBuilder } from './nfe-xml-builder';
import { INTERESTADUAL, SIMPLES_102 } from './__fixtures__/inputs';
import { itemNetValue, netValueTotal } from './net-value';

/** Valor líquido of the NT 2026.008 (`vUnComLiq`, `vProdLiq`, `vProdLiqTot`), only with NFE_NET_VALUE=send. */
const schema = new XmllintSchemaValidator();
const service = new ProductFiscalService(fixtureIbptTable());

const NORMAL_SETTINGS = {
  ...SETTINGS,
  crt: 3 as const,
  defaultIcmsCst: '00' as const,
  defaultPisCst: '01',
  defaultCofinsCst: '01',
};
const NORMAL_RATES = {
  pCredSN: null,
  pICMS: '18.0000',
  pPIS: '0.6500',
  pCOFINS: '3.0000',
};
const SIMPLES_RATES = { pCredSN: null, pICMS: null, pPIS: null, pCOFINS: null };

async function simplesDraft(input: NfeInput): Promise<NfeDraft> {
  const built = buildDraft(input, issuerFixture(), SETTINGS, 'test');
  return (await service.enrich(built, input.items, SIMPLES_RATES)).draft;
}

async function normalDraft(input: NfeInput): Promise<NfeDraft> {
  const built = buildDraft(
    input,
    issuerFixture({ crt: 3 }),
    NORMAL_SETTINGS,
    'test',
  );
  return (await service.enrich(built, input.items, NORMAL_RATES)).draft;
}

const xmlOf = (draft: NfeDraft, netValue: boolean) =>
  NfeXmlBuilder.for(draft)
    .withNumber(1, 10)
    .withCnf('12345678')
    .withIssuedAt('2026-12-21T10:00:00-03:00')
    .withVerProc('RGNotas 0.0.1')
    .withNetValue(netValue)
    .build();

const valid = async (built: ReturnType<typeof xmlOf>) =>
  schema.validate(
    withStructuralSignature(built.xml, built.referenceTag),
    'nfe',
  );

type Prod = Record<string, string>;
const parse = (xml: string) => {
  const infNFe = (
    new XMLParser({ parseTagValue: false }).parse(xml) as {
      NFe: {
        infNFe: {
          det: { prod: Prod } | { prod: Prod }[];
          total: Record<string, unknown>;
        };
      };
    }
  ).NFe.infNFe;
  const det = Array.isArray(infNFe.det) ? infNFe.det : [infNFe.det];
  return { prods: det.map((d) => d.prod), total: infNFe.total };
};

const cents = (value: string) => Math.round(Number(value) * 100);

describe('valor líquido (NT 2026.008)', () => {
  it('is left out by default', async () => {
    const built = xmlOf(await simplesDraft(SIMPLES_102), false);
    expect(built.xml).not.toContain('vUnComLiq');
    expect(built.xml).not.toContain('vProdLiq');
  });

  it('Simples: the net value is the price, the total sums the items, and the XSD accepts it', async () => {
    const built = xmlOf(await simplesDraft(INTERESTADUAL), true);
    const { prods, total } = parse(built.xml);
    for (const prod of prods) {
      expect(Number(prod.vUnComLiq)).toBe(Number(prod.vUnCom));
      // I11c-20: vProdLiq = vUnComLiq x qCom, to the cent.
      expect(
        Math.abs(
          cents(prod.vProdLiq) -
            Math.round(Number(prod.vUnComLiq) * Number(prod.qCom) * 100),
        ),
      ).toBeLessThanOrEqual(1);
    }
    // W01a-20: vProdLiqTot = sum of the items.
    expect(cents(total.vProdLiqTot as string)).toBe(
      prods.reduce((sum, prod) => sum + cents(prod.vProdLiq), 0),
    );
    // vProdLiqTot comes before ICMSTot in the layout.
    expect(built.xml.indexOf('<vProdLiqTot>')).toBeLessThan(
      built.xml.indexOf('<ICMSTot>'),
    );
    expect(await valid(built)).toEqual({ ok: true });
  });

  it('regime normal: the price less ICMS, PIS and COFINS charged by rate; valid XSD', async () => {
    const draft = await normalDraft(SIMPLES_102);
    const built = xmlOf(draft, true);
    const [prod] = parse(built.xml).prods;
    // 18% + 0.65% + 3% = 21.65%: the net unit price is 78.35% of the price.
    const expectedUnit = Number(prod.vUnCom) * 0.7835;
    expect(Number(prod.vUnComLiq)).toBeCloseTo(expectedUnit, 8);
    expect(cents(prod.vProdLiq)).toBe(
      Math.round(expectedUnit * Number(prod.qCom) * 100),
    );
    expect(await valid(built)).toEqual({ ok: true });
  });

  it('ICMS with a reduced base takes out only what is left of the rate', async () => {
    const input: NfeInput = {
      ...SIMPLES_102,
      items: [{ ...SIMPLES_102.items[0], tax: { cst: '20', pRedBC: 50 } }],
    };
    const draft = await normalDraft(input);
    const [item] = draft.items;
    // 18% on half the base (9%) + 0.65% + 3% = 12.65%.
    expect(Number(itemNetValue(item).vUnComLiq)).toBeCloseTo(
      Number(item.unitPrice) * 0.8735,
      8,
    );
    expect(netValueTotal(draft.items)).toBe(itemNetValue(item).vProdLiq);
  });
});
