/**
 * The per-account release of NF-e and NFC-e in production, set by the platform admin in Admin →
 * Contas. Production needs it and the platform switch `NFE_PRODUCTION_ENABLED`; homologação never
 * reads it.
 */
export abstract class NfeLiveRelease {
  /** When the account was released, or null. */
  abstract releasedAt(tenantId: string): Promise<Date | null>;
  /** Turns it on (keeping the first date) or off. False when the account does not exist. */
  abstract set(tenantId: string, enabled: boolean): Promise<boolean>;
}
