/**
 * WhatsApp "click to chat" links (wa.me). The number goes in the international format, digits
 * only; a Brazilian number typed with DDD (10 or 11 digits) gets the country code 55.
 */
export function whatsappPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits === "") return null;
  if (digits.length === 10 || digits.length === 11) return digits.startsWith("0") ? null : `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return digits;
  return null;
}

/** Opens WhatsApp with the text ready; without a number the person picks the contact there. */
export function whatsappUrl(phone: string | null, text: string): string {
  return `https://wa.me/${phone ?? ""}?text=${encodeURIComponent(text)}`;
}
