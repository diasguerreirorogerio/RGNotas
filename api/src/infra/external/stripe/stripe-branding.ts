import type Stripe from 'stripe';

/**
 * RGNotas look for the Stripe Checkout page, sent with every session so it does not
 * depend on the account's dashboard branding (olive green by default).
 * Colors follow the product: near-black background and the RGConnect brand blue. The brand is
 * type-only (no symbol), so no logo image is sent: Checkout shows the display name instead.
 */

/** `displayName` comes from Admin → Cobrança (default RGNotas). */
export const checkoutBranding = (
  displayName: string,
): Stripe.Checkout.SessionCreateParams.BrandingSettings => ({
  display_name: displayName,
  background_color: '#0a0a0a',
  button_color: '#4c8dff',
  border_style: 'rounded',
  font_family: 'inter',
});
