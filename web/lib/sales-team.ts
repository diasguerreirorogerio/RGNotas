/** Equipe de vendas: helpers of the team page and of the photos of the sales app (RG Vendas). */
import type { SalesCustomer } from "./api";

/** Monday to Saturday and Sunday, in the order a week of visits is read: the bit the API uses for each day. */
export const WEEKDAYS = [
  { key: "mon", bit: 2 }, { key: "tue", bit: 4 }, { key: "wed", bit: 8 }, { key: "thu", bit: 16 },
  { key: "fri", bit: 32 }, { key: "sat", bit: 64 }, { key: "sun", bit: 1 },
] as const;

/** "1.500", "1500,50" or "R$ 1.500,50" to cents; null when it is not an amount. Blank is no goal. */
export function parseGoal(text: string): number | null | undefined {
  const clean = text.replace(/R\$|\s/g, "");
  if (!clean) return undefined;
  const plain = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(clean) ? clean.replace(/\./g, "") : clean;
  return /^\d+(\.\d{1,2})?$/.test(plain) ? Math.round(Number(plain) * 100) : null;
}

const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Customers whose name, city or document has the text, of one salesperson ("none" = with no salesperson). */
export function filterCustomers(customers: readonly SalesCustomer[], text: string, owner: string): SalesCustomer[] {
  const words = fold(text).trim().split(/\s+/).filter(Boolean);
  return customers.filter((c) => {
    if (owner && (owner === "none" ? c.salespersonId !== null : c.salespersonId !== owner)) return false;
    const hay = `${fold(c.name)} ${fold(c.address?.city ?? "")} ${c.taxId}`;
    return words.every((word) => hay.includes(word.replace(/[./-]/g, "")) || hay.includes(word));
  });
}

/** Largest photo the API takes (see MAX_PHOTO_BYTES). */
export const MAX_PHOTO_BYTES = 60_000;

/** Reduces a picture to a square-ish JPEG the phones download fast; the base64 without the prefix. */
export async function shrinkPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  for (const [side, quality] of [[480, 0.8], [400, 0.7], [320, 0.6], [240, 0.5]] as const) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) break;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const content = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
    if (content && (content.length * 3) / 4 <= MAX_PHOTO_BYTES) return content;
  }
  throw new Error("photo");
}
