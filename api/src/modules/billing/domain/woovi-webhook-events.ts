/**
 * The Woovi events WooviPaymentsService.handleEvent acts on. Admin → Cobrança registers one
 * Woovi webhook for each (a Woovi webhook carries a single event).
 */
export const WOOVI_WEBHOOK_EVENTS = [
  'OPENPIX:CHARGE_COMPLETED',
  'OPENPIX:CHARGE_EXPIRED',
  'OPENPIX:SUBSCRIPTION_AUTHORIZED',
  'OPENPIX:SUBSCRIPTION_REJECTED',
  'OPENPIX:SUBSCRIPTION_CANCELLED',
] as const;
