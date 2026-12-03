/** Published after a plan payment is delivered; card payments get Stripe's own receipt. */
export const PLAN_PAYMENT_CONFIRMED = 'billing.plan-payment-confirmed';

export interface PlanPaymentConfirmedEvent {
  name: typeof PLAN_PAYMENT_CONFIRMED;
  tenantId: string;
  paymentId: string;
}

export const planPaymentConfirmed = (
  tenantId: string,
  paymentId: string,
): PlanPaymentConfirmedEvent => ({
  name: PLAN_PAYMENT_CONFIRMED,
  tenantId,
  paymentId,
});
