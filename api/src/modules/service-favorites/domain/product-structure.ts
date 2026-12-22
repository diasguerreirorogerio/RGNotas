import { PRODUCT_DESCRIPTION_MAX } from './product-sheet';
import type { ServiceFavorite } from './service-favorite';

/** Most variations one grid makes, and most products in one kit. */
export const MAX_VARIANTS = 100;
export const MAX_KIT_ITEMS = 30;
export const VARIANT_LABEL_MAX = 60;
const OPTION_MAX = 20;

/** A size/colour variation: an ordinary product that points to the product it came from. */
export interface ProductVariant {
  id: string;
  variantOf: string;
  variant: string;
}

/** One product a kit is made of. */
export interface KitComponent {
  kitId: string;
  componentId: string;
  /** How many of it go in one kit. */
  quantity: number;
}

/** Which products are variations and which are kits, for the whole company. */
export interface ProductStructure {
  variants: ProductVariant[];
  kits: KitComponent[];
}

/** The sizes and colours to combine; either list may be empty, not both. */
export interface VariantGrid {
  sizes: string[];
  colors: string[];
}

export class ProductStructureError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function options(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = raw.replace(/\s+/g, ' ').trim();
    if (!value) continue;
    if (value.length > OPTION_MAX)
      throw new ProductStructureError(
        'PRODUCT_VARIANT_OPTION_INVALID',
        `Each size or colour has up to ${OPTION_MAX} characters`,
      );
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/** Every size with every colour, in the order typed: "P Azul", "P Preto", "M Azul"... */
export function variantLabels(grid: VariantGrid): string[] {
  const sizes = options(grid.sizes);
  const colors = options(grid.colors);
  if (sizes.length === 0 && colors.length === 0)
    throw new ProductStructureError(
      'PRODUCT_VARIANTS_EMPTY',
      'Inform at least one size or colour',
    );
  const labels =
    sizes.length === 0
      ? colors
      : colors.length === 0
        ? sizes
        : sizes.flatMap((size) => colors.map((color) => `${size} ${color}`));
  if (labels.length > MAX_VARIANTS)
    throw new ProductStructureError(
      'PRODUCT_VARIANTS_TOO_MANY',
      `One grid makes up to ${MAX_VARIANTS} variations`,
    );
  return labels;
}

/** The variation's description goes on the note: the product's, then the label. */
export function variantDescription(
  product: Pick<ServiceFavorite, 'description'>,
  label: string,
): string {
  const description = `${product.description.trim()} ${label}`;
  if (description.length > PRODUCT_DESCRIPTION_MAX)
    throw new ProductStructureError(
      'PRODUCT_VARIANT_DESCRIPTION_TOO_LONG',
      `The description with the size and colour has up to ${PRODUCT_DESCRIPTION_MAX} characters`,
    );
  return description;
}

/** The product's code with the variation's number ("CAM-01"); empty when the product has none. */
export function variantCode(code: string | null, index: number): string {
  if (!code) return '';
  return `${code}-${String(index + 1).padStart(2, '0')}`.slice(0, 60);
}

/**
 * Checks a kit before it is saved: no repeated product, no kit inside a kit, nothing made of
 * itself, a positive quantity. `isKit` tells which products already are kits.
 */
export function checkKit(
  kitId: string,
  items: Array<{ componentId: string; quantity: number }>,
  isKit: (id: string) => boolean,
): Array<{ componentId: string; quantity: number }> {
  if (items.length > MAX_KIT_ITEMS)
    throw new ProductStructureError(
      'PRODUCT_KIT_TOO_MANY',
      `A kit has up to ${MAX_KIT_ITEMS} products`,
    );
  const merged = new Map<string, number>();
  for (const item of items) {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0)
      throw new ProductStructureError(
        'PRODUCT_KIT_QUANTITY_INVALID',
        'Each product of the kit needs a quantity above zero',
      );
    if (item.componentId === kitId)
      throw new ProductStructureError(
        'PRODUCT_KIT_SELF',
        'A kit cannot contain itself',
      );
    if (isKit(item.componentId))
      throw new ProductStructureError(
        'PRODUCT_KIT_NESTED',
        'A kit cannot contain another kit',
      );
    merged.set(
      item.componentId,
      (merged.get(item.componentId) ?? 0) + item.quantity,
    );
  }
  return [...merged].map(([componentId, quantity]) => ({
    componentId,
    quantity: Math.round(quantity * 10_000) / 10_000,
  }));
}

export abstract class ProductStructureRepository {
  abstract structure(
    companyId: string,
    tenantId: string,
  ): Promise<ProductStructure>;
  /** A product of the company (kind product); null when it does not exist. */
  abstract product(
    id: string,
    companyId: string,
    tenantId: string,
  ): Promise<(ServiceFavorite & { variantOf: string | null }) | null>;
  /** Ids of the company's products among `ids` (kind product). */
  abstract existing(
    ids: string[],
    companyId: string,
    tenantId: string,
  ): Promise<string[]>;
  /**
   * Saves one product per label, copying the fiscal data and the price of `product`. A label whose
   * description already exists is linked to the product instead of repeated. Returns the variations.
   */
  abstract createVariants(
    product: ServiceFavorite,
    variants: Array<{ label: string; description: string; code: string }>,
  ): Promise<ProductVariant[]>;
  /** Replaces what the kit is made of (an empty list stops it being a kit). */
  abstract setKit(
    kitId: string,
    companyId: string,
    tenantId: string,
    items: Array<{ componentId: string; quantity: number }>,
  ): Promise<KitComponent[]>;
}
