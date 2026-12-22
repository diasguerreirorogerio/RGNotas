import { XMLParser } from 'fast-xml-parser';
import { runValidators } from '@/modules/fiscal-core/application/emission-pipeline';
import { XmllintSchemaValidator } from '@/infra/external/nfe/sefaz/schema-validator';
import { withStructuralSignature } from '@/infra/external/nfe/sefaz/xml-signer';
import { SETTINGS, issuerFixture } from '../../testing/draft-fixture';
import { buildDraft } from '../nfe-draft';
import { contentFromDraft } from '../nfe-draft-mapper';
import type { NfeInput, NfeItemBatchInput } from '../nfe-input';
import { NFE_PRE_SEND_VALIDATORS } from '../validators';
import { NfeXmlBuilder } from './nfe-xml-builder';
import { SIMPLES_102 } from './__fixtures__/inputs';

/** Lot and expiry of the items (`rastro`) against the NF-e 4.00 XSD. */
const schema = new XmllintSchemaValidator();

const LOT: NfeItemBatchInput = {
  number: ' L2026-118 ',
  quantity: 2,
  manufacturedOn: '2026-11-02',
  expiresOn: '2027-05-02',
  aggregationCode: '17891234567895',
};
const withBatches = (...batches: NfeItemBatchInput[]): NfeInput => ({
  ...SIMPLES_102,
  items: [{ ...SIMPLES_102.items[0], batches }, ...SIMPLES_102.items.slice(1)],
});

const draftOf = (input: NfeInput) =>
  buildDraft(input, issuerFixture(), SETTINGS, 'test');

const xmlOf = (input: NfeInput) =>
  NfeXmlBuilder.for(draftOf(input))
    .withNumber(1, 10)
    .withCnf('12345678')
    .withIssuedAt('2026-12-21T10:00:00-03:00')
    .withVerProc('RGNotas 0.0.1')
    .build();

describe('lot and expiry (rastro)', () => {
  it('goes in prod after indTot, one rastro per lot; valid XSD', async () => {
    const built = xmlOf(
      withBatches(LOT, {
        ...LOT,
        number: 'L2',
        quantity: 0.5,
        aggregationCode: undefined,
      }),
    );
    const prod = (
      new XMLParser({
        parseTagValue: false,
        isArray: (name) => name === 'det' || name === 'rastro',
      }).parse(built.xml) as {
        NFe: { infNFe: { det: { prod: Record<string, unknown> }[] } };
      }
    ).NFe.infNFe.det[0].prod;
    expect(prod.rastro).toEqual([
      {
        nLote: 'L2026-118',
        qLote: '2.000',
        dFab: '2026-11-02',
        dVal: '2027-05-02',
        cAgreg: '17891234567895',
      },
      { nLote: 'L2', qLote: '0.500', dFab: '2026-11-02', dVal: '2027-05-02' },
    ]);
    expect(
      await schema.validate(
        withStructuralSignature(built.xml, built.referenceTag),
        'nfe',
      ),
    ).toEqual({ ok: true });
  });

  it('is kept with the stored item, so a later attempt builds the same XML', () => {
    const draft = draftOf(withBatches(LOT));
    const props = contentFromDraft(draft);
    expect(props.items[0].batches).toEqual(draft.items[0].batches);
    expect(
      contentFromDraft(draftOf(SIMPLES_102)).items[0].batches,
    ).toBeUndefined();
  });

  it('refuses an expiry before the manufacture', async () => {
    const issues = await runValidators(
      NFE_PRE_SEND_VALIDATORS,
      draftOf(withBatches({ ...LOT, expiresOn: '2026-01-01' })),
      { environment: 'test' },
    );
    expect(issues).toContainEqual(
      expect.objectContaining({
        code: 'BATCH_INVALID',
        field: 'items[0].batches[0].expiresOn',
      }),
    );
  });

  it('leaves rastro out when the item has no lot', () => {
    expect(xmlOf(SIMPLES_102).xml).not.toContain('<rastro>');
  });
});
