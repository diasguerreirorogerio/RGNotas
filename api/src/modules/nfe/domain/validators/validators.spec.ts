import { runValidators } from '@/modules/fiscal-core/application/emission-pipeline';
import { NFE_PRE_SEND_VALIDATORS } from './index';
import { draftFixture, inputFixture } from '../../testing/draft-fixture';
import type { NfeInput, NfeItemInput } from '../nfe-input';
import { buildAccessKey } from '../access-key';

const run = (input: Partial<NfeInput> = {}, issuer = {}) =>
  runValidators(NFE_PRE_SEND_VALIDATORS, draftFixture(input, issuer), {
    environment: 'test',
  });

const item = (overrides: Partial<NfeItemInput> = {}): NfeItemInput => ({
  ...inputFixture().items[0],
  ...overrides,
});

const recipient = (overrides: Record<string, unknown> = {}) => ({
  ...inputFixture().recipient,
  ...overrides,
});

describe('NFE_PRE_SEND_VALIDATORS', () => {
  it('passes a valid document', async () => {
    expect(await run()).toEqual([]);
  });

  describe('card', () => {
    const pay = (tPag: string, card?: NfeInput['payments'][0]['card']) =>
      run({ payments: [{ tPag, amount: 20, card }] });
    const codes = (issues: Array<{ code: string }>) =>
      issues.map((i) => i.code);

    it('Pix without card passes: the minimal group is added', async () => {
      expect(await pay('17')).toEqual([]);
    });

    it('integrated payment (tpIntegra 1) without CNPJ and authorization is refused', async () => {
      expect(codes(await pay('03', { tpIntegra: 1 }))).toEqual([
        'NFCE_CARD_DATA_REQUIRED',
      ]);
    });

    it('card with cash is refused', async () => {
      expect(codes(await pay('01', {}))).toEqual(['NFCE_CARD_NOT_ALLOWED']);
    });

    it('a wrong receiver CNPJ and a too long terminal id are refused', async () => {
      expect(
        codes(
          await pay('04', {
            cnpjReceb: '11222333000100',
            idTermPag: 'T'.repeat(41),
          }),
        ),
      ).toEqual(['TAX_ID_INVALID', 'NFCE_CARD_TERMINAL_INVALID']);
    });

    it('a valid receiver CNPJ and terminal pass', async () => {
      expect(
        await pay('17', { cnpjReceb: '11222333000181', idTermPag: 'CAIXA 1' }),
      ).toEqual([]);
    });
  });

  describe('transport', () => {
    const codes = (issues: Array<{ code: string }>) =>
      issues.map((i) => i.code);

    it('a full freight passes', async () => {
      expect(
        await run({
          transport: {
            modFrete: 0,
            carrier: {
              taxId: '11222333000181',
              name: 'Transportes',
              state: 'SP',
            },
            vehicle: { plate: 'ABC1D23', state: 'SP' },
            volumes: [{ quantity: 1, netWeight: 1, grossWeight: 2 }],
          },
        }),
      ).toEqual([]);
    });

    it('a carrier with modFrete 9 is refused', async () => {
      expect(
        codes(
          await run({
            transport: { modFrete: 9, carrier: { name: 'Transportes' } },
          }),
        ),
      ).toEqual(['NFE_TRANSPORT_WITHOUT_FREIGHT']);
    });

    it('a wrong plate, CNPJ, IE and weights are refused', async () => {
      expect(
        codes(
          await run({
            transport: {
              modFrete: 0,
              carrier: {
                taxId: '11222333000100',
                stateRegistration: 'X1',
              },
              vehicle: { plate: 'AB-12' },
              volumes: [{ quantity: 1.5, netWeight: 5, grossWeight: 4 }],
            },
          }),
        ),
      ).toEqual([
        'TAX_ID_INVALID',
        'NFE_CARRIER_IE_INVALID',
        'NFE_VEHICLE_PLATE_INVALID',
        'NFE_VOLUME_QUANTITY_INVALID',
        'NFE_VOLUME_WEIGHT_INVALID',
      ]);
    });

    it('empty carrier and volumes are left out, not refused', async () => {
      expect(
        await run({
          transport: {
            modFrete: 1,
            carrier: { name: '  ', taxId: '' },
            volumes: [{}],
          },
        }),
      ).toEqual([]);
    });
  });

  describe('billing', () => {
    const codes = (issues: Array<{ code: string }>) =>
      issues.map((i) => i.code);
    const total = inputFixture().payments[0].amount;

    it('installments that add up to the total pass', async () => {
      expect(
        await run({
          billing: {
            installments: [
              { dueDate: '2099-01-10', amount: total - 1 },
              { dueDate: '2099-02-10', amount: 1 },
            ],
          },
        }),
      ).toEqual([]);
    });

    it('a past or impossible due date, a zero installment and a sum above the total are refused', async () => {
      expect(
        codes(
          await run({
            billing: {
              installments: [
                { dueDate: '2000-01-01', amount: total },
                { dueDate: '2099-02-30', amount: 0 },
              ],
            },
          }),
        ),
      ).toEqual([
        'NFE_INSTALLMENT_DUE_DATE_PAST',
        'NFE_INSTALLMENT_DUE_DATE_INVALID',
        'NFE_INSTALLMENT_AMOUNT_INVALID',
      ]);
      expect(
        codes(
          await run({
            billing: {
              installments: [{ dueDate: '2099-01-01', amount: total + 1 }],
            },
          }),
        ),
      ).toEqual(['NFE_INSTALLMENTS_ABOVE_TOTAL']);
    });
  });

  describe('tax id', () => {
    it('accepts a CNPJ and an alphanumeric CNPJ', async () => {
      expect(
        await run({
          recipient: recipient({
            taxId: '11.222.333/0001-81',
            indIeDest: 9,
          }),
        }),
      ).toEqual([]);
      expect(
        await run({ recipient: recipient({ taxId: '12.ABC.345/01DE-35' }) }),
      ).toEqual([]);
    });

    it.each(['123.456.789-00', '11222333000182', '123', ''])(
      'refuses %p',
      async (taxId) => {
        const issues = await run({ recipient: recipient({ taxId }) });
        expect(issues).toEqual([
          expect.objectContaining({
            field: 'recipient.taxId',
            code: 'TAX_ID_INVALID',
          }),
        ]);
      },
    );
  });

  describe('recipient state registration', () => {
    it('requires the IE of a contributor', async () => {
      expect(
        (await run({ recipient: recipient({ indIeDest: 1 }) }))[0],
      ).toMatchObject({
        code: 'RECIPIENT_IE_INVALID',
        field: 'recipient.stateRegistration',
      });
      expect(
        await run({
          recipient: recipient({
            indIeDest: 1,
            stateRegistration: '110.042.490.114',
          }),
        }),
      ).toEqual([]);
    });

    it.each([2, 9])('forbids an IE when indIeDest is %s', async (indIeDest) => {
      const issues = await run({
        recipient: recipient({ indIeDest, stateRegistration: '110042490114' }),
      });
      expect(issues.map((i) => i.code)).toEqual(['RECIPIENT_IE_INVALID']);
    });

    it('refuses an indIeDest outside 1, 2 and 9', async () => {
      const issues = await run({ recipient: recipient({ indIeDest: 3 }) });
      expect(issues[0]).toMatchObject({ field: 'recipient.indIeDest' });
    });
  });

  it('requires an NCM with 8 digits, naming the item', async () => {
    const issues = await run({
      items: [item(), item({ ncm: '1234567' })],
      payments: [{ tPag: '17', amount: 40 }],
    });
    expect(issues).toEqual([
      expect.objectContaining({ field: 'items[1].ncm', code: 'NCM_INVALID' }),
    ]);
  });

  describe('CFOP and destination', () => {
    it('wants 5xxx inside the UF and 6xxx outside it', async () => {
      expect(
        (
          await run({
            items: [item({ cfop: '6102' })],
            payments: [{ tPag: '17', amount: 20 }],
          })
        ).map((i) => i.code),
      ).toEqual(['CFOP_DESTINATION_MISMATCH']);
      const rj = recipient({
        address: { ...inputFixture().recipient.address, state: 'RJ' },
      });
      expect(
        await run({ recipient: rj, items: [item({ cfop: '6102' })] }),
      ).toEqual([]);
      expect(
        (await run({ recipient: rj })).map((i) => [i.field, i.code]),
      ).toEqual([['items[0].cfop', 'CFOP_DESTINATION_MISMATCH']]);
    });

    it('refuses a CFOP that is not 4 digits', async () => {
      expect(
        (await run({ items: [item({ cfop: '51' })] })).map((i) => i.code),
      ).toEqual(['CFOP_DESTINATION_MISMATCH']);
    });
  });

  it('accepts CSOSN 102, 101, 400 and 500 and refuses any other', async () => {
    for (const csosn of ['102', '101', '400', '500'])
      expect(await run({ items: [item({ tax: { csosn } })] })).toEqual([]);
    expect(await run({ items: [item({ tax: { csosn: '900' } })] })).toEqual([
      expect.objectContaining({
        field: 'items[0].tax.csosn',
        code: 'CSOSN_NOT_SUPPORTED',
      }),
    ]);
  });

  describe('text charset (Review Focus 3)', () => {
    it('refuses an emoji and names the field', async () => {
      const issues = await run({ items: [item({ description: 'Caneca 😀' })] });
      expect(issues).toEqual([
        expect.objectContaining({
          field: 'items[0].description',
          code: 'TEXT_CHARSET_INVALID',
        }),
      ]);
    });

    it('accepts & < " and accents', async () => {
      expect(
        await run({
          items: [item({ description: 'Café & Cia <"promo"> ação' })],
          additionalInfo: 'Pedido #1 & "obs" <ok> à vista',
        }),
      ).toEqual([]);
    });

    it('refuses control characters and line breaks in additionalInfo', async () => {
      expect(
        (await run({ additionalInfo: 'linha 1\nlinha 2' })).map((i) => i.field),
      ).toEqual(['additionalInfo']);
    });

    it('covers the recipient name and the nature of the operation', async () => {
      const issues = await run({
        natOp: 'Venda 🚀',
        recipient: recipient({ name: 'Zé 🙂' }),
      });
      expect(issues.map((i) => i.field)).toEqual(['natOp', 'recipient.name']);
    });
  });

  describe('phase 1 scope', () => {
    it('refuses the purposes it does not issue (3, ajuste)', async () => {
      expect(await run({ finNfe: 3 })).toEqual([
        expect.objectContaining({
          field: 'finNfe',
          code: 'OUT_OF_PHASE1_SCOPE',
        }),
      ]);
    });

    it('accepts the regime normal (CRT 3) and skips the CSOSN for it', async () => {
      expect(
        await run({ items: [item({ tax: { csosn: '900' } })] }, { crt: 3 }),
      ).toEqual([]);
    });

    it('refuses a CRT that is not Simples, MEI or regime normal', async () => {
      expect(await run({}, { crt: 2 })).toEqual([
        expect.objectContaining({
          field: 'company.crt',
          code: 'OUT_OF_PHASE1_SCOPE',
        }),
      ]);
    });
  });

  describe('purpose: complementar and devolução', () => {
    const sale = buildAccessKey({
      cUF: '35',
      issuedAt: '2026-12-01T10:00:00-03:00',
      cnpj: '11222333000181',
      model: 55,
      series: 1,
      number: 1,
      tpEmis: 1,
      cNF: '12345678',
    });
    const codes = (issues: Array<{ code: string; field: string }>) =>
      issues.map((i) => `${i.field}:${i.code}`);
    /** A customer sends back the goods of the sale: entrada, CFOP 1202, no payment. */
    const devolution = (overrides: Partial<NfeInput> = {}) =>
      run({
        finNfe: 4,
        tpNf: 0,
        references: [sale],
        items: [item({ cfop: '1202' })],
        payments: [{ tPag: '90', amount: 0 }],
        ...overrides,
      });

    it('accepts a devolução of a sale (entrada, 1202, no payment)', async () => {
      expect(await devolution()).toEqual([]);
    });

    it('accepts a devolução of a purchase (saída, 5202) and keys typed with spaces', async () => {
      expect(
        await devolution({
          tpNf: 1,
          items: [item({ cfop: '5202' })],
          references: [sale.replace(/(\d{4})/g, '$1 ').trim()],
        }),
      ).toEqual([]);
    });

    it('accepts a complementar with the original key and a normal payment', async () => {
      expect(await run({ finNfe: 2, references: [sale] })).toEqual([]);
    });

    it('asks for the original key on a complementar or a devolução', async () => {
      expect(codes(await run({ finNfe: 2 }))).toEqual([
        'references:NFE_REFERENCE_REQUIRED',
      ]);
      expect(codes(await devolution({ references: [] }))).toEqual([
        'references:NFE_REFERENCE_REQUIRED',
      ]);
    });

    it('refuses a key with a wrong check digit, another model or twice the same', async () => {
      const wrongDv = `${sale.slice(0, 43)}${(Number(sale[43]) + 1) % 10}`;
      const nfse = `${sale.slice(0, 20)}99${sale.slice(22)}`;
      expect(
        codes(await devolution({ references: [sale, wrongDv, nfse, sale] })),
      ).toEqual([
        'references[1]:NFE_REFERENCE_INVALID',
        'references[2]:NFE_REFERENCE_INVALID',
        'references[3]:NFE_REFERENCE_INVALID',
      ]);
    });

    it('refuses a NFC-e key on a sale NF-e, but not on a complementar or a devolução (NT 2026.002)', async () => {
      const nfce = buildAccessKey({
        cUF: '52',
        issuedAt: '2026-12-01T10:00:00-03:00',
        cnpj: '11222333000181',
        model: 65,
        series: 1,
        number: 7,
        tpEmis: 1,
        cNF: '12345678',
      });
      expect(codes(await run({ references: [sale, nfce] }))).toEqual([
        'references[1]:NFE_REFERENCE_NFCE_ON_SALE',
      ]);
      expect(await run({ finNfe: 2, references: [nfce] })).toEqual([]);
      expect(await devolution({ references: [nfce] })).toEqual([]);
    });

    it('keeps return CFOPs to the devolução, and the devolução to them', async () => {
      expect(codes(await run({ items: [item({ cfop: '5202' })] }))).toEqual([
        'items[0].cfop:NFE_RETURN_CFOP_NOT_RETURN',
      ]);
      expect(
        codes(await devolution({ items: [item({ cfop: '1102' })] })),
      ).toEqual(['items[0].cfop:NFE_RETURN_CFOP_REQUIRED']);
    });

    it('checks the first digit of the CFOP against the direction', async () => {
      expect(
        codes(await devolution({ items: [item({ cfop: '5202' })] })),
      ).toEqual(['items[0].cfop:CFOP_DESTINATION_MISMATCH']);
    });

    it('only issues an entrada as a devolução', async () => {
      expect(
        codes(await run({ tpNf: 0, items: [item({ cfop: '1102' })] })),
      ).toEqual(['tpNf:NFE_ENTRY_ONLY_RETURN']);
    });

    it('asks for "sem pagamento" on a devolução', async () => {
      expect(
        codes(await devolution({ payments: [{ tPag: '17', amount: 20 }] })),
      ).toEqual(['payments:NFE_RETURN_PAYMENT']);
    });
  });

  it('returns every problem at once, in order', async () => {
    const issues = await run({
      recipient: recipient({ taxId: '111' }),
      items: [item({ ncm: '1' })],
      payments: [{ tPag: '17', amount: 1 }],
    });
    expect(issues.map((i) => i.code)).toEqual([
      'TAX_ID_INVALID',
      'NCM_INVALID',
      'PAYMENTS_TOTAL_MISMATCH',
    ]);
  });
});
