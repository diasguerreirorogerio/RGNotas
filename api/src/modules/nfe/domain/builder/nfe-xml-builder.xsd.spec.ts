import { XMLParser } from 'fast-xml-parser';
import { runValidators } from '@/modules/fiscal-core/application/emission-pipeline';
import { XmllintSchemaValidator } from '@/infra/external/nfe/sefaz/schema-validator';
import { withStructuralSignature } from '@/infra/external/nfe/sefaz/xml-signer';
import { buildDraft } from '../nfe-draft';
import type { NfeInput } from '../nfe-input';
import { NFE_PRE_SEND_VALIDATORS } from '../validators';
import { NfeXmlBuilder } from './nfe-xml-builder';
import {
  ALL_FIXTURES,
  DEVOLUCAO_VENDA,
  SALE_KEY,
  TEXTO_ESPECIAL,
} from './__fixtures__/inputs';
import { SETTINGS, issuerFixture } from '../../testing/draft-fixture';

/** The "XSD in CI" of design spec 9.1.3: every fixture builds, signs structurally and passes the XSD. */
const schema = new XmllintSchemaValidator();
const draftOf = (input: Parameters<typeof buildDraft>[0]) =>
  buildDraft(input, issuerFixture(), SETTINGS, 'test');

const builderOf = (input: Parameters<typeof buildDraft>[0]) =>
  NfeXmlBuilder.for(draftOf(input))
    .withNumber(1, 10)
    .withCnf('12345678')
    .withIssuedAt('2026-11-26T10:00:00-03:00')
    .withVerProc('RGNotas 0.0.1')
    .withRespTec({
      cnpj: '11222333000181',
      contact: 'RGNotas Suporte',
      email: 'contato@rgconnect.tech',
      phone: '1133334444',
    });

describe('NfeXmlBuilder against the NF-e 4.00 XSD', () => {
  it.each(Object.entries(ALL_FIXTURES))(
    '%s passes the validators',
    async (_, input) => {
      expect(
        await runValidators(NFE_PRE_SEND_VALIDATORS, draftOf(input), {
          environment: 'test',
        }),
      ).toEqual([]);
    },
  );

  it.each(Object.entries(ALL_FIXTURES))(
    '%s passes the XSD',
    async (_, input) => {
      const built = builderOf(input).build();
      const result = await schema.validate(
        withStructuralSignature(built.xml, built.referenceTag),
        'nfe',
      );
      expect(result).toEqual({ ok: true });
    },
  );

  it('escapes & < " and accents and still passes the XSD (Review Focus 3)', async () => {
    const built = builderOf(TEXTO_ESPECIAL).build();
    expect(built.xml).toContain('Venda &amp; revenda');
    expect(built.xml).toContain('&lt;especial&gt;');
    expect(built.xml).not.toContain('<especial>');
    // Parsed back, the text is exactly what the customer sent.
    const parsed = new XMLParser({ parseTagValue: false }).parse(built.xml) as {
      NFe: {
        infNFe: {
          infAdic: { infCpl: string };
          det: { prod: { xProd: string } };
        };
      };
    };
    expect(parsed.NFe.infNFe.det.prod.xProd).toBe(
      'Café & chá <especial> "premium" ação nº 1',
    );
    expect(parsed.NFe.infNFe.infAdic.infCpl).toBe(
      'Obs: pedido #77 & "urgente" <ok> à vista',
    );
    expect(
      await schema.validate(
        withStructuralSignature(built.xml, built.referenceTag),
        'nfe',
      ),
    ).toEqual({ ok: true });
  });

  it('a devolução de venda is an entrada with the sale in NFref and no payment', () => {
    const { xml } = builderOf(DEVOLUCAO_VENDA).build();
    expect(xml).toContain('<tpNF>0</tpNF>');
    expect(xml).toContain('<finNFe>4</finNFe>');
    expect(xml).toContain(
      `<verProc>RGNotas 0.0.1</verProc><NFref><refNFe>${SALE_KEY}</refNFe></NFref></ide>`,
    );
    expect(xml).toContain('<CFOP>1202</CFOP>');
    expect(xml).toContain('<detPag><tPag>90</tPag><vPag>0.00</vPag></detPag>');
  });

  it('a normal NF-e has no NFref and stays a saída', () => {
    const { xml } = builderOf(ALL_FIXTURES['simples-102']).build();
    expect(xml).toContain('<tpNF>1</tpNF>');
    expect(xml).not.toContain('<NFref>');
  });

  describe('card group (rejection 391 of the SEFAZ)', () => {
    const base = ALL_FIXTURES['simples-102'];
    const paying = (payments: NfeInput['payments']) => ({
      ...base,
      payments,
    });
    const xmlOf = (payments: NfeInput['payments']) =>
      builderOf(paying(payments)).build();

    it.each(['03', '04', '17'])(
      'tPag %s gets <card><tpIntegra>2</tpIntegra></card> and passes the XSD',
      async (tPag) => {
        const built = xmlOf([{ tPag, amount: 20 }]);
        expect(built.xml).toContain(
          `<tPag>${tPag}</tPag><vPag>20.00</vPag><card><tpIntegra>2</tpIntegra></card>`,
        );
        expect(
          await schema.validate(
            withStructuralSignature(built.xml, built.referenceTag),
            'nfe',
          ),
        ).toEqual({ ok: true });
      },
    );

    it('cash (01) goes without the card group', () => {
      expect(xmlOf([{ tPag: '01', amount: 20 }]).xml).not.toContain('<card>');
    });

    it('the card the caller sent is respected and passes the XSD', async () => {
      const built = xmlOf([
        {
          tPag: '03',
          amount: 20,
          card: {
            tpIntegra: 1,
            cnpj: '11.222.333/0001-81',
            tBand: '01',
            cAut: 'A1B2C3',
          },
        },
      ]);
      expect(built.xml).toContain(
        '<card><tpIntegra>1</tpIntegra><CNPJ>11222333000181</CNPJ><tBand>01</tBand><cAut>A1B2C3</cAut></card>',
      );
      expect(
        await schema.validate(
          withStructuralSignature(built.xml, built.referenceTag),
          'nfe',
        ),
      ).toEqual({ ok: true });
    });
  });

  it('the integrated payment with the receiver CNPJ and the terminal passes the XSD in the order of the layout', async () => {
    const input: NfeInput = {
      ...ALL_FIXTURES['simples-102'],
      payments: [
        {
          tPag: '03',
          amount: ALL_FIXTURES['simples-102'].payments[0].amount,
          card: {
            tpIntegra: 1,
            cnpj: '11222333000181',
            tBand: '02',
            cAut: '123456',
            cnpjReceb: '11.222.333/0001-81',
            idTermPag: 'POS-01',
          },
        },
      ],
    };
    expect(
      await runValidators(NFE_PRE_SEND_VALIDATORS, draftOf(input), {
        environment: 'test',
      }),
    ).toEqual([]);
    const built = builderOf(input).build();
    expect(built.xml).toContain(
      '<card><tpIntegra>1</tpIntegra><CNPJ>11222333000181</CNPJ><tBand>02</tBand><cAut>123456</cAut><CNPJReceb>11222333000181</CNPJReceb><idTermPag>POS-01</idTermPag></card>',
    );
    expect(
      await schema.validate(
        withStructuralSignature(built.xml, built.referenceTag),
        'nfe',
      ),
    ).toEqual({ ok: true });
  });

  it('installments go in cobr (fat and dup numbered by due date) and pass the XSD', async () => {
    const base = ALL_FIXTURES['simples-102'];
    const total = base.payments[0].amount;
    const input: NfeInput = {
      ...base,
      payments: [{ tPag: '15', amount: total }],
      billing: {
        installments: [
          { dueDate: '2099-03-01', amount: total / 2 },
          { dueDate: '2099-02-01', amount: total / 2 },
        ],
      },
    };
    expect(
      await runValidators(NFE_PRE_SEND_VALIDATORS, draftOf(input), {
        environment: 'test',
      }),
    ).toEqual([]);
    const built = builderOf(input).build();
    expect(built.xml).toContain('<cobr><fat><nFat>10</nFat>');
    expect(built.xml).toMatch(
      /<dup><nDup>001<\/nDup><dVenc>2099-02-01<\/dVenc>.*<dup><nDup>002<\/nDup><dVenc>2099-03-01<\/dVenc>/,
    );
    expect(built.xml.indexOf('<cobr>')).toBeGreaterThan(
      built.xml.indexOf('</transp>'),
    );
    expect(built.xml.indexOf('<cobr>')).toBeLessThan(
      built.xml.indexOf('<pag>'),
    );
    expect(
      await schema.validate(
        withStructuralSignature(built.xml, built.referenceTag),
        'nfe',
      ),
    ).toEqual({ ok: true });
  });

  it('freight with carrier, vehicle and volumes passes the validators and the XSD', async () => {
    const input: NfeInput = {
      ...ALL_FIXTURES['simples-102'],
      transport: {
        modFrete: 1,
        carrier: {
          taxId: '11222333000181',
          name: 'Transportes Rapidos Ltda',
          stateRegistration: 'ISENTO',
          address: 'Rua A, 10, Centro',
          city: 'Sao Paulo',
          state: 'SP',
        },
        vehicle: { plate: 'ABC1234', state: 'SP', rntc: '12345678' },
        volumes: [
          {
            quantity: 3,
            species: 'CAIXA',
            brand: 'RG',
            numbering: '1-3',
            netWeight: 30,
            grossWeight: 31.25,
          },
        ],
      },
    };
    expect(
      await runValidators(NFE_PRE_SEND_VALIDATORS, draftOf(input), {
        environment: 'test',
      }),
    ).toEqual([]);
    const built = builderOf(input).build();
    expect(built.xml).toContain(
      '<transp><modFrete>1</modFrete><transporta><CNPJ>11222333000181</CNPJ>',
    );
    expect(built.xml).toContain('<pesoB>31.250</pesoB>');
    expect(
      await schema.validate(
        withStructuralSignature(built.xml, built.referenceTag),
        'nfe',
      ),
    ).toEqual({ ok: true });
  });

  it('is refused by the XSD when the NCM is wrong, so the XSD is really being applied', async () => {
    const input = ALL_FIXTURES['simples-102'];
    const bad = { ...input, items: [{ ...input.items[0], ncm: '1' }] };
    const built = builderOf(bad).build();
    const result = await schema.validate(
      withStructuralSignature(built.xml, built.referenceTag),
      'nfe',
    );
    expect(result.ok).toBe(false);
  });
});
