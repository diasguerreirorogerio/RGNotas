import {
  initialProductContext,
  type CompanyNormalRates,
  type ProductFiscalContext,
  type ProductFiscalItem,
} from '../../../domain/fiscal/product-fiscal';
import { IcmsNormalStep } from './icms-normal.step';

const item = (
  overrides: Partial<ProductFiscalItem> = {},
): ProductFiscalItem => ({
  nItem: 1,
  ncm: '61091000',
  origin: 0,
  csosn: '102',
  cst: '00',
  pisCst: '01',
  cofinsCst: '01',
  baseCents: 10000,
  overrides: {},
  ...overrides,
});

const RATES: CompanyNormalRates = {
  pICMS: '18.0000',
  pPIS: '0.6500',
  pCOFINS: '3.0000',
};

const context = (
  items: ProductFiscalItem[],
  companyNormal: CompanyNormalRates | null = RATES,
): ProductFiscalContext =>
  initialProductContext({
    uf: 'SP',
    crt: 3,
    issueDate: '2026-12-17',
    ibsCbsRequired: false,
    companyPCredSN: null,
    companyNormal,
    items,
  });

const step = new IcmsNormalStep();
const run = async (
  items: ProductFiscalItem[],
  companyNormal?: CompanyNormalRates | null,
) => step.run(context(items, companyNormal));

describe('IcmsNormalStep', () => {
  it('CST 00: base is the value of the item; ICMS, PIS and COFINS by the company rates', async () => {
    const out = await run([item()]);
    expect(out.issues).toEqual([]);
    expect(out.calc[0].normal).toEqual({
      icms: {
        cst: '00',
        vBC: '100.00',
        pICMS: '18.0000',
        vICMS: '18.00',
      },
      pis: {
        cst: '01',
        group: 'Aliq',
        vBC: '100.00',
        rate: '0.6500',
        value: '0.65',
      },
      cofins: {
        cst: '01',
        group: 'Aliq',
        vBC: '100.00',
        rate: '3.0000',
        value: '3.00',
      },
    });
  });

  it('the rates of the item win over the company ones and round half up', async () => {
    const out = await run([
      item({
        baseCents: 3333,
        overrides: { pICMS: '12.0000', pPIS: '1.6500', pCOFINS: '7.6000' },
      }),
    ]);
    expect(out.calc[0].normal).toMatchObject({
      icms: { vBC: '33.33', pICMS: '12.0000', vICMS: '4.00' },
      pis: { rate: '1.6500', value: '0.55' },
      cofins: { rate: '7.6000', value: '2.53' },
    });
  });

  it('CST 20: the ICMS goes over the reduced base', async () => {
    const out = await run([
      item({ cst: '20', overrides: { pRedBC: '33.3300' } }),
    ]);
    expect(out.calc[0].normal?.icms).toEqual({
      cst: '20',
      vBC: '66.67',
      pRedBC: '33.3300',
      pICMS: '18.0000',
      vICMS: '12.00',
    });
  });

  it('CST 20 without the reduction is an issue', async () => {
    const out = await run([item({ cst: '20' })]);
    expect(out.issues).toEqual([
      expect.objectContaining({
        code: 'ICMS_REDUCTION_REQUIRED',
        field: 'items[0].tax.pRedBC',
      }),
    ]);
  });

  it('CST 00 with no ICMS rate anywhere is an issue; nothing is invented', async () => {
    const out = await run([item()], {
      pICMS: null,
      pPIS: '0.6500',
      pCOFINS: '3.0000',
    });
    expect(out.issues).toEqual([
      expect.objectContaining({
        code: 'ICMS_RATE_REQUIRED',
        field: 'items[0].tax.pICMS',
      }),
    ]);
    expect(out.calc[0].normal).toBeUndefined();
  });

  it.each(['40', '41', '50', '51'])(
    'CST %s carries no ICMS values',
    async (cst) => {
      const out = await run([item({ cst })]);
      expect(out.calc[0].normal?.icms).toEqual({ cst });
    },
  );

  it('CST 60: the ST withheld before goes only when it was sent, and all together', async () => {
    const plain = await run([item({ cst: '60' })]);
    expect(plain.calc[0].normal?.icms).toEqual({ cst: '60' });
    const st = {
      vBCSTRet: '50.00',
      pST: '18.0000',
      vICMSSTRet: '9.00',
    };
    const sent = await run([item({ cst: '60', overrides: { icms500: st } })]);
    expect(sent.calc[0].normal?.icms).toEqual({ cst: '60', st });
    const partial = await run([
      item({ cst: '60', overrides: { icms500: { pST: '18.0000' } } }),
    ]);
    expect(partial.issues).toEqual([
      expect.objectContaining({ code: 'ICMS_60_INCOMPLETE' }),
    ]);
  });

  it('CST 90: values only with a rate', async () => {
    const none = await run([item({ cst: '90' })], {
      pICMS: null,
      pPIS: '0.6500',
      pCOFINS: '3.0000',
    });
    expect(none.calc[0].normal?.icms).toEqual({ cst: '90' });
    const rated = await run([item({ cst: '90' })]);
    expect(rated.calc[0].normal?.icms).toMatchObject({
      vBC: '100.00',
      vICMS: '18.00',
    });
  });

  it('refuses an ICMS CST it does not issue (30, ST without the ICMS of the operation)', async () => {
    const out = await run([item({ cst: '30' })]);
    expect(out.issues).toEqual([
      expect.objectContaining({
        code: 'ICMS_CST_NOT_SUPPORTED',
        field: 'items[0].tax.cst',
      }),
    ]);
  });

  it('PIS/COFINS 04 to 09 are not taxed (NT); 49 and the like are zeroed other operations', async () => {
    const out = await run([item({ pisCst: '06', cofinsCst: '49' })], {
      pICMS: '18.0000',
      pPIS: null,
      pCOFINS: null,
    });
    expect(out.issues).toEqual([]);
    expect(out.calc[0].normal?.pis).toEqual({ cst: '06', group: 'NT' });
    expect(out.calc[0].normal?.cofins).toEqual({
      cst: '49',
      group: 'Outr',
      vBC: '0.00',
      rate: '0.0000',
      value: '0.00',
    });
  });

  it('PIS/COFINS 01 without a rate is an issue; 03 (by quantity) is not supported', async () => {
    const noRate = await run([item()], {
      pICMS: '18.0000',
      pPIS: null,
      pCOFINS: '3.0000',
    });
    expect(noRate.issues).toEqual([
      expect.objectContaining({
        code: 'PIS_RATE_REQUIRED',
        field: 'items[0].tax.pPIS',
      }),
    ]);
    const byQuantity = await run([item({ cofinsCst: '03' })]);
    expect(byQuantity.issues).toEqual([
      expect.objectContaining({ code: 'COFINS_CST_NOT_SUPPORTED' }),
    ]);
  });
});
