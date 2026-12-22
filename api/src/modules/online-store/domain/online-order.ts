import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

export type OnlineStorePlatform = 'nuvemshop';
export type OnlineOrderStatus = 'pending' | 'invoiced' | 'ignored';

export interface OnlineStoreScope {
  tenantId: string;
  environment: ExecutionEnvironment;
}

/** The buyer as the NF-e recipient takes it; the city's IBGE code is left to the person. */
export interface OnlineOrderCustomer {
  name: string;
  /** CPF or CNPJ, digits only. */
  taxId: string | null;
  email: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  zip: string | null;
  city: string | null;
  /** UF, two letters. */
  state: string | null;
}

export interface OnlineOrderItem {
  /** The saved product matched by SKU or description; null when none matched. */
  productId: string | null;
  sku: string | null;
  description: string;
  /** From the saved product; empty when no product matched. */
  ncm: string;
  cfop: string;
  unit: string;
  quantity: number;
  unitPrice: number;
}

/** What a paid order of the store becomes before the NF-e. */
export interface MappedOrder {
  externalId: string;
  externalNumber: string | null;
  customer: OnlineOrderCustomer;
  items: OnlineOrderItem[];
  shippingCents: number;
  discountCents: number;
  totalCents: number;
  paidAt: Date | null;
}

export interface OnlineOrder extends MappedOrder {
  id: string;
  companyId: string;
  connectionId: string;
  status: OnlineOrderStatus;
  nfeDocumentId: string | null;
  createdAt: Date;
}

export interface OnlineStoreConnection {
  id: string;
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
  platform: OnlineStorePlatform;
  publicId: string;
  storeId: string;
  lastEventAt: Date | null;
  createdAt: Date;
}

/** A saved product, as far as matching an order line needs it. */
export interface CatalogProduct {
  id: string;
  code: string | null;
  description: string;
  ncm: string | null;
  cfop: string | null;
  unit: string | null;
}

const UF_BY_NAME: Record<string, string> = {
  acre: 'AC',
  alagoas: 'AL',
  amapa: 'AP',
  amazonas: 'AM',
  bahia: 'BA',
  ceara: 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  goias: 'GO',
  maranhao: 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  para: 'PA',
  paraiba: 'PB',
  parana: 'PR',
  pernambuco: 'PE',
  piaui: 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  rondonia: 'RO',
  roraima: 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  sergipe: 'SE',
  tocantins: 'TO',
};

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** "Goiás", "GO" or "go" as "GO"; null when it is not a state of Brazil. */
export function ufOf(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = plain(value);
  if (/^[a-z]{2}$/.test(text)) {
    const uf = text.toUpperCase();
    return Object.values(UF_BY_NAME).includes(uf) ? uf : null;
  }
  return UF_BY_NAME[text] ?? null;
}

const str = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : null;
};
const cents = (value: unknown): number => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number * 100) : 0;
};
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

/** The saved product of an order line: same SKU as the code, then the same name (any case). */
export function matchProduct(
  catalog: readonly CatalogProduct[],
  sku: string | null,
  name: string,
): CatalogProduct | undefined {
  if (sku) {
    const bySku = catalog.find(
      (product) => product.code && product.code === sku,
    );
    if (bySku) return bySku;
  }
  const key = plain(name);
  return catalog.find((product) => plain(product.description) === key);
}

/**
 * A Nuvemshop order (`GET /v1/{store}/orders/{id}`) as the order to issue: the buyer, each line with
 * the saved product it matched, the shipping and the discount. Fields read as the Nuvemshop API
 * documents them [não verificado: confirm with a real order of the store].
 */
export function mapNuvemshopOrder(
  order: unknown,
  catalog: readonly CatalogProduct[],
): MappedOrder {
  const o = record(order);
  const customer = record(o.customer);
  const address = record(o.shipping_address);
  const identification = str(
    o.contact_identification ?? customer.identification,
    20,
  );
  const taxId = identification?.replace(/\D/g, '') ?? '';
  const products = Array.isArray(o.products) ? o.products : [];
  const items: OnlineOrderItem[] = products.map((raw) => {
    const line = record(raw);
    const description = str(line.name, 120) ?? 'Produto';
    const sku = str(line.sku, 60);
    const product = matchProduct(catalog, sku, description);
    return {
      productId: product?.id ?? null,
      sku,
      description: product?.description ?? description,
      ncm: product?.ncm ?? '',
      cfop: product?.cfop ?? '5102',
      unit: product?.unit ?? 'UN',
      quantity: Math.max(Number(line.quantity) || 0, 0),
      unitPrice: cents(line.price) / 100,
    };
  });
  const paid = str(o.paid_at, 40);
  return {
    externalId: str(o.id, 40) ?? '',
    externalNumber: str(o.number, 40),
    customer: {
      name:
        str(o.contact_name ?? customer.name ?? address.name, 60) ??
        'Consumidor',
      taxId: taxId.length === 11 || taxId.length === 14 ? taxId : null,
      email: str(o.contact_email ?? customer.email, 254)?.toLowerCase() ?? null,
      street: str(address.address, 60),
      number: str(address.number, 60),
      complement: str(address.floor, 60),
      district: str(address.locality, 60),
      zip: str(address.zipcode, 9)?.replace(/\D/g, '') || null,
      city: str(address.city, 60),
      state: ufOf(address.province),
    },
    items: items.filter((item) => item.quantity > 0),
    shippingCents: cents(o.shipping_cost_customer),
    discountCents: cents(o.discount),
    totalCents: cents(o.total),
    paidAt: paid && !Number.isNaN(Date.parse(paid)) ? new Date(paid) : null,
  };
}

/**
 * Nuvemshop signs each webhook with HMAC-SHA256 of the raw body, keyed by the app's secret, in the
 * `x-linkedstore-hmac-sha256` header [não verificado: hex digest, as the Nuvemshop docs show it].
 */
export function validNuvemshopSignature(
  rawBody: Buffer,
  secret: string,
  header: string | undefined,
): boolean {
  if (!header || !secret) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const given = Buffer.from(
    header.trim(),
    /^[0-9a-f]+$/i.test(header.trim()) ? 'hex' : 'base64',
  );
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The webhook's body: `{ store_id, event, id }`. Null when it is not one. */
export function parseNuvemshopEvent(
  rawBody: Buffer,
): { storeId: string; event: string; orderId: string } | null {
  try {
    const body = record(JSON.parse(rawBody.toString('utf8')));
    const storeId = str(body.store_id, 20);
    const event = str(body.event, 40);
    const orderId = str(body.id, 40);
    if (!storeId || !event || !orderId) return null;
    if (!/^\d+$/.test(storeId) || !/^\d+$/.test(orderId)) return null;
    return { storeId, event, orderId };
  } catch {
    return null;
  }
}

export abstract class OnlineStoreRepository {
  abstract connections(
    scope: OnlineStoreScope,
  ): Promise<OnlineStoreConnection[]>;
  abstract companyBelongs(
    scope: OnlineStoreScope,
    companyId: string,
  ): Promise<boolean>;
  abstract saveConnection(
    scope: OnlineStoreScope,
    input: {
      companyId: string;
      publicId: string;
      storeId: string;
      accessTokenEnc: string;
      appSecretEnc: string;
    },
  ): Promise<OnlineStoreConnection>;
  abstract deleteConnection(
    scope: OnlineStoreScope,
    id: string,
  ): Promise<boolean>;
  /** Webhook only (no tenant yet): the connection by its public id, with its encrypted secrets. */
  abstract byPublicId(
    publicId: string,
  ): Promise<
    | (OnlineStoreConnection & { accessTokenEnc: string; appSecretEnc: string })
    | null
  >;
  abstract catalog(
    connection: OnlineStoreConnection,
  ): Promise<CatalogProduct[]>;
  /** Saves the order once; false when it was already there. */
  abstract saveOrder(
    connection: OnlineStoreConnection,
    order: MappedOrder,
  ): Promise<boolean>;
  abstract orders(
    scope: OnlineStoreScope,
    status: OnlineOrderStatus | undefined,
  ): Promise<OnlineOrder[]>;
  abstract order(
    scope: OnlineStoreScope,
    id: string,
  ): Promise<OnlineOrder | null>;
  abstract setStatus(
    scope: OnlineStoreScope,
    id: string,
    status: 'pending' | 'ignored',
  ): Promise<OnlineOrder | null>;
  abstract markInvoiced(
    scope: OnlineStoreScope,
    id: string,
    documentId: string,
  ): Promise<OnlineOrder | null>;
  /** The note's company and status, to link it. */
  abstract note(
    scope: OnlineStoreScope,
    documentId: string,
  ): Promise<{ companyId: string; status: string } | null>;
}

/** Reads an order from the platform's API. */
export abstract class OnlineStoreClient {
  abstract order(
    storeId: string,
    accessToken: string,
    orderId: string,
  ): Promise<unknown>;
}
