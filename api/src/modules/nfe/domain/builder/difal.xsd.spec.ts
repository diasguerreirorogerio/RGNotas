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
import { INTERESTADUAL } from './__fixtures__/inputs';

/** DIFAL of a CRT 3 NF-e to a consumer in another state who is not a contributor (NF-e 4.00 XSD). */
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
  pICMS: '12.0000',
  pPIS: '0.6500',
  pCOFINS: '3.0000',
};

/** One item to a consumer (CPF, no IE) in RJ, from an issuer in SP: CFOP 6108. */
function consumerSale(tax: NfeItemTaxInput, indIeDest: 1 | 9 = 9): NfeInput {
  const item = { ...INTERESTADUAL.items[0], cfop: '6108', tax };
  return {
    ...INTERESTADUAL,
    recipient:
      indIeDest === 9
        ? {
            ...INTERESTADUAL.recipient,
            taxId: '529.982.247-25',
            name: 'Maria da Silva',
            indIeDest: 9,
            stateRegistration: undefined,
          }
        : INTERESTADUAL.recipient,
    items: [indIeDest === 9 ? item : { ...item, cfop: '6102' }],
    payments: [{ tPag: '01', amount: 0 }],
  };
}

async function draftOf(sale: NfeInput): Promise<NfeDraft> {
  const first = buildDraft(
    sale,
    issuerFixture({ crt: 3 }),
    NORMAL_SETTINGS,
    'test',
  );
  const input = {
    ...sale,
    change: 0,
    payments: [{ tPag: '01', amount: first.totals.vNF / 100 }],
  };
  const built = buildDraft(
    input,
    issuerFixture({ crt: 3 }),
    NORMAL_SETTINGS,
    'test',
  );
  expect(
    await runValidators(NFE_PRE_SEND_VALIDATORS, built, {
      environment: 'test',
    }),
  ).toEqual([]);
  return (await service.enrich(built, input.items, RATES)).draft;
}

const xmlOf = (draft: NfeDraft) =>
  NfeXmlBuilder.for(draft)
    .withNumber(1, 10)
    .withCnf('12345678')
    .withIssuedAt('2026-12-21T10:00:00-03:00')
    .withVerProc('RGNotas 0.0.1')
    .build();

type Node = Record<string, Record<string, string> | string>;
const parse = (xml: string) => {
  const infNFe = (
    new XMLParser({ parseTagValue: false }).parse(xml) as {
      NFe: {
        infNFe: {
          det: { imposto: Node };
          total: { ICMSTot: Record<string, string> };
        };
      };
    }
  ).NFe.infNFe;
  return { imposto: infNFe.det.imposto, totals: infNFe.total.ICMSTot };
};

describe('DIFAL (ICMSUFDest)', () => {
  it('base única with FCP: the group after COFINS, the totals, no change in vNF; valid XSD', async () => {
    const draft = await draftOf(
      consumerSale({ pICMSUFDest: 18, pFCPUFDest: 2 }),
    );
    const built = xmlOf(draft);
    const { imposto, totals } = parse(built.xml);
    const difal = imposto.ICMSUFDest as Record<string, string>;
    const base = Number(difal.vBCUFDest);
    expect(difal).toMatchObject({
      pICMSUFDest: '18.0000',
      pICMSInter: '12.00',
      pICMSInterPart: '100.0000',
      pFCPUFDest: '2.0000',
      vICMSUFRemet: '0.00',
    });
    expect(Number(difal.vICMSUFDest)).toBeCloseTo(
      Math.round(base * 18) / 100 - Math.round(base * 12) / 100,
      2,
    );
    expect(Object.keys(imposto).indexOf('ICMSUFDest')).toBe(
      Object.keys(imposto).indexOf('COFINS') + 1,
    );
    expect(totals).toMatchObject({
      vICMSUFDest: difal.vICMSUFDest,
      vFCPUFDest: difal.vFCPUFDest,
      vICMSUFRemet: '0.00',
    });
    expect(Number(totals.vNF)).toBe(draft.totals.vNF / 100);
    expect(
      await schema.validate(
        withStructuralSignature(built.xml, built.referenceTag),
        'nfe',
      ),
    ).toEqual({ ok: true });
  });

  it('base dupla passes the XSD too', async () => {
    const draft = await draftOf(
      consumerSale({ pICMSUFDest: 20, difalBase: 'double' }),
    );
    const built = xmlOf(draft);
    expect(parse(built.xml).imposto.ICMSUFDest).toBeDefined();
    expect(
      await schema.validate(
        withStructuralSignature(built.xml, built.referenceTag),
        'nfe',
      ),
    ).toEqual({ ok: true });
  });

  it('without the rate of the destination the note is refused (DIFAL_RATE_REQUIRED)', async () => {
    const input = consumerSale({});
    const built = buildDraft(
      input,
      issuerFixture({ crt: 3 }),
      NORMAL_SETTINGS,
      'test',
    );
    await expect(
      service.enrich(built, input.items, RATES),
    ).rejects.toMatchObject({
      response: {
        details: [expect.objectContaining({ code: 'DIFAL_RATE_REQUIRED' })],
      },
    });
  });

  it('a sale to a contributor in another state has no DIFAL', async () => {
    const draft = await draftOf(consumerSale({ pICMSUFDest: 18 }, 1));
    expect(xmlOf(draft).xml).not.toContain('ICMSUFDest');
  });
});
