import { Injectable } from '@nestjs/common';
import {
  ProductStructureError,
  ProductStructureRepository,
  checkKit,
  variantCode,
  variantDescription,
  variantLabels,
} from '../domain/product-structure';
import type {
  KitComponent,
  ProductStructure,
  ProductVariant,
  VariantGrid,
} from '../domain/product-structure';

export class ProductStructureNotFoundError extends Error {
  readonly code = 'PRODUCT_NOT_FOUND';
  constructor() {
    super('Product not found');
  }
}

/** The size/colour grid and the kits of a company's products. */
@Injectable()
export class ProductStructureService {
  constructor(private readonly repository: ProductStructureRepository) {}

  structure(companyId: string, tenantId: string): Promise<ProductStructure> {
    return this.repository.structure(companyId, tenantId);
  }

  async createVariants(
    productId: string,
    companyId: string,
    tenantId: string,
    grid: VariantGrid,
  ): Promise<ProductVariant[]> {
    const product = await this.repository.product(
      productId,
      companyId,
      tenantId,
    );
    if (!product) throw new ProductStructureNotFoundError();
    if (product.variantOf)
      throw new ProductStructureError(
        'PRODUCT_IS_VARIANT',
        'A variation cannot have its own grid; use the product it came from',
      );
    const { kits } = await this.repository.structure(companyId, tenantId);
    if (kits.some((item) => item.kitId === productId))
      throw new ProductStructureError(
        'PRODUCT_KIT_VARIANTS',
        'A kit cannot have sizes or colours',
      );
    const labels = variantLabels(grid);
    return this.repository.createVariants(
      product,
      labels.map((label, index) => ({
        label,
        description: variantDescription(product, label),
        code: variantCode(product.code, index),
      })),
    );
  }

  async setKit(
    kitId: string,
    companyId: string,
    tenantId: string,
    items: Array<{ componentId: string; quantity: number }>,
  ): Promise<KitComponent[]> {
    const kit = await this.repository.product(kitId, companyId, tenantId);
    if (!kit) throw new ProductStructureNotFoundError();
    const { kits, variants } = await this.repository.structure(
      companyId,
      tenantId,
    );
    const kitIds = new Set(kits.map((item) => item.kitId));
    if (items.length > 0 && kits.some((item) => item.componentId === kitId))
      throw new ProductStructureError(
        'PRODUCT_KIT_NESTED',
        'This product is part of another kit, so it cannot be a kit',
      );
    if (items.length > 0 && variants.some((v) => v.variantOf === kitId))
      throw new ProductStructureError(
        'PRODUCT_KIT_VARIANTS',
        'A product with sizes or colours cannot be a kit',
      );
    const checked = checkKit(kitId, items, (id) => kitIds.has(id));
    const found = new Set(
      await this.repository.existing(
        checked.map((item) => item.componentId),
        companyId,
        tenantId,
      ),
    );
    if (checked.some((item) => !found.has(item.componentId)))
      throw new ProductStructureError(
        'PRODUCT_KIT_COMPONENT_NOT_FOUND',
        'A product of the kit was not found in this company',
      );
    return this.repository.setKit(kitId, companyId, tenantId, checked);
  }
}
