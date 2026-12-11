/** Published once per payment the platform received (plan or extra invoices, any provider). */
export const SALE_CONFIRMED = 'billing.sale-confirmed';

export interface SaleConfirmedEvent {
  name: typeof SALE_CONFIRMED;
  tenantId: string;
  paymentId: string;
}

export const saleConfirmed = (
  tenantId: string,
  paymentId: string,
): SaleConfirmedEvent => ({ name: SALE_CONFIRMED, tenantId, paymentId });
