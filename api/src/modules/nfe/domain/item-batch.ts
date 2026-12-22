/**
 * Traceability of an item (`rastro`, I80 to I85): the lot of the product, how much of the item came
 * from it, the manufacture and expiry dates and, optionally, the aggregation code (GTIN of the
 * package). Up to 500 per item. Medicines, food and agricultural inputs often need it.
 */
export interface NfeItemBatch {
  /** `nLote`: 1 to 20 characters. */
  number: string;
  /** `qLote`: 3 decimals. */
  quantity: string;
  /** `dFab`, `YYYY-MM-DD`. */
  manufacturedOn: string;
  /** `dVal`, `YYYY-MM-DD`. */
  expiresOn: string;
  /** `cAgreg`: up to 20 characters. */
  aggregationCode?: string | null;
}

export const MAX_BATCHES_PER_ITEM = 500;
