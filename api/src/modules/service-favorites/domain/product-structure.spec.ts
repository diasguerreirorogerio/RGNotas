import {
  ProductStructureError,
  checkKit,
  variantCode,
  variantDescription,
  variantLabels,
} from './product-structure';

function codeOf(work: () => unknown): string | undefined {
  try {
    work();
  } catch (error) {
    if (error instanceof ProductStructureError) return error.code;
    throw error;
  }
  return undefined;
}

describe('variantLabels', () => {
  it('combines every size with every colour, in the order typed', () => {
    expect(
      variantLabels({ sizes: ['P', ' M '], colors: ['Azul', 'Preto'] }),
    ).toEqual(['P Azul', 'P Preto', 'M Azul', 'M Preto']);
  });

  it('takes sizes alone or colours alone, dropping blanks and repeats', () => {
    expect(
      variantLabels({ sizes: ['38', '', '39', '38'], colors: [] }),
    ).toEqual(['38', '39']);
    expect(variantLabels({ sizes: [], colors: ['azul', 'Azul'] })).toEqual([
      'azul',
    ]);
  });

  it('refuses an empty grid, a long option and too many combinations', () => {
    expect(codeOf(() => variantLabels({ sizes: [' '], colors: [] }))).toBe(
      'PRODUCT_VARIANTS_EMPTY',
    );
    expect(
      codeOf(() => variantLabels({ sizes: ['x'.repeat(21)], colors: [] })),
    ).toBe('PRODUCT_VARIANT_OPTION_INVALID');
    const many = Array.from({ length: 11 }, (_, i) => `T${i}`);
    expect(codeOf(() => variantLabels({ sizes: many, colors: many }))).toBe(
      'PRODUCT_VARIANTS_TOO_MANY',
    );
  });
});

describe('variantDescription and variantCode', () => {
  it('adds the label to the description and numbers the code', () => {
    expect(variantDescription({ description: 'Camiseta ' }, 'M Azul')).toBe(
      'Camiseta M Azul',
    );
    expect(variantCode('CAM', 0)).toBe('CAM-01');
    expect(variantCode('CAM', 11)).toBe('CAM-12');
    expect(variantCode('', 3)).toBe('');
    expect(variantCode(null, 3)).toBe('');
  });

  it('refuses a description longer than the note allows', () => {
    expect(
      codeOf(() => variantDescription({ description: 'x'.repeat(118) }, 'GG')),
    ).toBe('PRODUCT_VARIANT_DESCRIPTION_TOO_LONG');
  });
});

describe('checkKit', () => {
  const none = () => false;

  it('merges a product listed twice', () => {
    expect(
      checkKit(
        'kit',
        [
          { componentId: 'a', quantity: 1 },
          { componentId: 'b', quantity: 0.5 },
          { componentId: 'a', quantity: 2 },
        ],
        none,
      ),
    ).toEqual([
      { componentId: 'a', quantity: 3 },
      { componentId: 'b', quantity: 0.5 },
    ]);
  });

  it('refuses itself, another kit and a quantity of zero', () => {
    expect(
      codeOf(() =>
        checkKit('kit', [{ componentId: 'kit', quantity: 1 }], none),
      ),
    ).toBe('PRODUCT_KIT_SELF');
    expect(
      codeOf(() =>
        checkKit('kit', [{ componentId: 'other', quantity: 1 }], () => true),
      ),
    ).toBe('PRODUCT_KIT_NESTED');
    expect(
      codeOf(() => checkKit('kit', [{ componentId: 'a', quantity: 0 }], none)),
    ).toBe('PRODUCT_KIT_QUANTITY_INVALID');
    const many = Array.from({ length: 31 }, (_, i) => ({
      componentId: `p${i}`,
      quantity: 1,
    }));
    expect(codeOf(() => checkKit('kit', many, none))).toBe(
      'PRODUCT_KIT_TOO_MANY',
    );
  });
});
