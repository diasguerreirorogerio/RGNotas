/** The size/colour grid and the kits of a company's products, as the API returns them. */
export interface ProductVariant {
  id: string;
  variantOf: string;
  variant: string;
}

export interface KitComponent {
  kitId: string;
  componentId: string;
  quantity: number;
}

export interface ProductStructure {
  variants: ProductVariant[];
  kits: KitComponent[];
}

export const EMPTY_STRUCTURE: ProductStructure = { variants: [], kits: [] };
export const MAX_VARIANTS = 100;
export const MAX_KIT_ITEMS = 30;

/** "P, M; G" or one per line: the options typed, without blanks or repeats (any case). */
export function parseOptions(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[,;\n]/)) {
    const value = raw.replace(/\s+/g, " ").trim();
    if (!value || seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    out.push(value);
  }
  return out;
}

/** The labels the API will make: every size with every colour, in the order typed. */
export function previewLabels(sizes: string[], colors: string[]): string[] {
  if (sizes.length === 0) return colors;
  if (colors.length === 0) return sizes;
  return sizes.flatMap((size) => colors.map((color) => `${size} ${color}`));
}

export function kitItemsOf(structure: ProductStructure, productId: string): KitComponent[] {
  return structure.kits.filter((item) => item.kitId === productId);
}

export function isKit(structure: ProductStructure, productId: string): boolean {
  return structure.kits.some((item) => item.kitId === productId);
}

/** The variation entry when the product came from a grid. */
export function variantOf(structure: ProductStructure, productId: string): ProductVariant | undefined {
  return structure.variants.find((item) => item.id === productId);
}

export function hasVariants(structure: ProductStructure, productId: string): boolean {
  return structure.variants.some((item) => item.variantOf === productId);
}

/** Part of some kit: it cannot become a kit itself. */
export function isKitPart(structure: ProductStructure, productId: string): boolean {
  return structure.kits.some((item) => item.componentId === productId);
}
