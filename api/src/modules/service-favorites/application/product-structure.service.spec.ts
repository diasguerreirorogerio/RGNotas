import {
  ProductStructureError,
  ProductStructureRepository,
} from '../domain/product-structure';
import type {
  KitComponent,
  ProductStructure,
  ProductVariant,
} from '../domain/product-structure';
import type { ServiceFavorite } from '../domain/service-favorite';
import {
  ProductStructureNotFoundError,
  ProductStructureService,
} from './product-structure.service';

const company = 'company-1';
const tenant = 'tenant-1';

function product(
  id: string,
  extra: Partial<ServiceFavorite> & { variantOf?: string | null } = {},
): ServiceFavorite & { variantOf: string | null } {
  return {
    id,
    tenantId: tenant,
    companyId: company,
    kind: 'product',
    label: 'Camiseta',
    description: 'Camiseta',
    serviceCode: null,
    amountCents: null,
    municipalityCode: null,
    code: 'CAM',
    gtin: null,
    ncm: '61091000',
    cest: null,
    cfop: '5102',
    unit: 'UN',
    unitPrice: 50,
    costPrice: 20,
    csosn: null,
    origin: 0,
    stockQuantity: null,
    stockMin: null,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    variantOf: null,
    ...extra,
  };
}

class FakeRepository extends ProductStructureRepository {
  products = new Map<string, ReturnType<typeof product>>();
  shape: ProductStructure = { variants: [], kits: [] };
  created: Array<{ label: string; description: string; code: string }> = [];
  savedKit: Array<{ componentId: string; quantity: number }> | null = null;

  structure(): Promise<ProductStructure> {
    return Promise.resolve(this.shape);
  }
  product(id: string) {
    return Promise.resolve(this.products.get(id) ?? null);
  }
  existing(ids: string[]): Promise<string[]> {
    return Promise.resolve(ids.filter((id) => this.products.has(id)));
  }
  createVariants(
    parent: ServiceFavorite,
    variants: Array<{ label: string; description: string; code: string }>,
  ): Promise<ProductVariant[]> {
    this.created = variants;
    return Promise.resolve(
      variants.map((v, i) => ({
        id: `v${i}`,
        variantOf: parent.id,
        variant: v.label,
      })),
    );
  }
  setKit(
    kitId: string,
    _company: string,
    _tenant: string,
    items: Array<{ componentId: string; quantity: number }>,
  ): Promise<KitComponent[]> {
    this.savedKit = items;
    return Promise.resolve(items.map((item) => ({ kitId, ...item })));
  }
}

async function codeOf(work: Promise<unknown>): Promise<string | undefined> {
  try {
    await work;
  } catch (error) {
    if (
      error instanceof ProductStructureError ||
      error instanceof ProductStructureNotFoundError
    )
      return error.code;
    throw error;
  }
  return undefined;
}

describe('ProductStructureService', () => {
  let repository: FakeRepository;
  let service: ProductStructureService;

  beforeEach(() => {
    repository = new FakeRepository();
    service = new ProductStructureService(repository);
    repository.products.set('shirt', product('shirt'));
    repository.products.set('cap', product('cap', { description: 'Boné' }));
  });

  it('makes one variation per size and colour, with description and code', async () => {
    const saved = await service.createVariants('shirt', company, tenant, {
      sizes: ['P', 'M'],
      colors: ['Azul'],
    });
    expect(repository.created).toEqual([
      { label: 'P Azul', description: 'Camiseta P Azul', code: 'CAM-01' },
      { label: 'M Azul', description: 'Camiseta M Azul', code: 'CAM-02' },
    ]);
    expect(saved.map((v) => v.variant)).toEqual(['P Azul', 'M Azul']);
  });

  it('refuses a grid on a missing product, on a variation and on a kit', async () => {
    const grid = { sizes: ['P'], colors: [] };
    expect(
      await codeOf(service.createVariants('nope', company, tenant, grid)),
    ).toBe('PRODUCT_NOT_FOUND');
    repository.products.set('v1', product('v1', { variantOf: 'shirt' }));
    expect(
      await codeOf(service.createVariants('v1', company, tenant, grid)),
    ).toBe('PRODUCT_IS_VARIANT');
    repository.shape.kits = [
      { kitId: 'shirt', componentId: 'cap', quantity: 1 },
    ];
    expect(
      await codeOf(service.createVariants('shirt', company, tenant, grid)),
    ).toBe('PRODUCT_KIT_VARIANTS');
  });

  it('saves a kit of products of the company', async () => {
    repository.products.set('kit', product('kit', { description: 'Kit' }));
    await service.setKit('kit', company, tenant, [
      { componentId: 'shirt', quantity: 2 },
      { componentId: 'cap', quantity: 1 },
    ]);
    expect(repository.savedKit).toEqual([
      { componentId: 'shirt', quantity: 2 },
      { componentId: 'cap', quantity: 1 },
    ]);
  });

  it('refuses a product from elsewhere, a kit inside a kit and a kit with a grid', async () => {
    repository.products.set('kit', product('kit', { description: 'Kit' }));
    expect(
      await codeOf(
        service.setKit('kit', company, tenant, [
          { componentId: 'ghost', quantity: 1 },
        ]),
      ),
    ).toBe('PRODUCT_KIT_COMPONENT_NOT_FOUND');
    repository.shape.kits = [
      { kitId: 'other', componentId: 'kit', quantity: 1 },
    ];
    expect(
      await codeOf(
        service.setKit('kit', company, tenant, [
          { componentId: 'shirt', quantity: 1 },
        ]),
      ),
    ).toBe('PRODUCT_KIT_NESTED');
    repository.shape = {
      kits: [],
      variants: [{ id: 'v1', variantOf: 'kit', variant: 'P' }],
    };
    expect(
      await codeOf(
        service.setKit('kit', company, tenant, [
          { componentId: 'shirt', quantity: 1 },
        ]),
      ),
    ).toBe('PRODUCT_KIT_VARIANTS');
  });

  it('lets any product stop being a kit', async () => {
    repository.shape.kits = [
      { kitId: 'other', componentId: 'shirt', quantity: 1 },
    ];
    await service.setKit('shirt', company, tenant, []);
    expect(repository.savedKit).toEqual([]);
  });
});
