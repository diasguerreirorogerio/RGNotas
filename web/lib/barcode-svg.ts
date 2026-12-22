import { validGtin } from "./barcode";

/** EAN digit patterns (7 modules each): L and G on the left half, R on the right. */
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((code) => code.replace(/./g, (bit) => (bit === "0" ? "1" : "0")));
const G = R.map((code) => code.split("").reverse().join(""));
/** Which left-half digits use G, by the first digit of an EAN-13. */
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** The 95 modules ("1" bar, "0" space) of an EAN-13 with a valid check digit. */
export function ean13Modules(code: string): string {
  const digits = code.split("").map(Number);
  const parity = PARITY[digits[0]];
  const left = digits.slice(1, 7).map((digit, index) => (parity[index] === "G" ? G : L)[digit]).join("");
  const right = digits.slice(7).map((digit) => R[digit]).join("");
  return `101${left}01010${right}101`;
}

/** The 67 modules of an EAN-8. */
export function ean8Modules(code: string): string {
  const digits = code.split("").map(Number);
  return `101${digits.slice(0, 4).map((d) => L[d]).join("")}01010${digits.slice(4).map((d) => R[d]).join("")}101`;
}

/** Code 128 bar and space widths of each value (0 to 105), then the stop (106). */
export const CODE128_WIDTHS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
] as const;
const START_B = 104;
const STOP = 106;

const widthsToModules = (widths: string) => widths.split("").map((w, i) => (i % 2 === 0 ? "1" : "0").repeat(Number(w))).join("");

/** True when Code 128 set B can print the text (ASCII 32 to 126, up to 40 characters). */
export const code128Printable = (text: string) => text.length > 0 && text.length <= 40 && /^[\x20-\x7e]+$/.test(text);

/** The modules of a Code 128 (set B) with its check value: start, data, check, stop. */
export function code128Modules(text: string): string {
  const values = text.split("").map((char) => char.charCodeAt(0) - 32);
  const check = (START_B + values.reduce((sum, value, index) => sum + value * (index + 1), 0)) % 103;
  return [START_B, ...values, check, STOP].map((value) => widthsToModules(CODE128_WIDTHS[value])).join("");
}

export type LabelBarcode = { kind: "ean13" | "ean8" | "code128"; text: string; modules: string };

/**
 * The barcode to print on a shelf label: the GTIN as EAN-13 or EAN-8 when its check digit is right (a
 * 12-digit UPC goes as EAN-13 with a leading zero), else the internal code as Code 128. Null when there
 * is neither.
 */
export function labelBarcode(gtin: string | null, code: string): LabelBarcode | null {
  const digits = (gtin ?? "").trim();
  if (validGtin(digits)) {
    if (digits.length === 8) return { kind: "ean8", text: digits, modules: ean8Modules(digits) };
    const ean = digits.length === 14 ? digits.slice(1) : digits.padStart(13, "0");
    if (digits.length !== 14 || validGtin(ean)) return { kind: "ean13", text: ean, modules: ean13Modules(ean) };
  }
  const internal = code.trim();
  return code128Printable(internal) ? { kind: "code128", text: internal, modules: code128Modules(internal) } : null;
}

/** The bars as [x, width] runs in modules, to draw as SVG rectangles. */
export function barRuns(modules: string): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (let index = 0; index < modules.length; index += 1) {
    if (modules[index] !== "1") continue;
    const start = index;
    while (modules[index + 1] === "1") index += 1;
    runs.push([start, index - start + 1]);
  }
  return runs;
}
